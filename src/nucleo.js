// Núcleo del agente con MOCHILA, compartido por la consola (agente.js) y la web (servidor.js).
// En cada turno: MOCHILA elige recuerdos (local, 0 tokens) → una sola llamada a Gemini responde
// Y extrae los hechos nuevos (JSON) → se integran en la memoria sin duplicar.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { llamarGemini } from './gemini.js';
import { seleccionar, integrar, estimarTokens } from './mochila.js';
import { comprimir, frases } from './compresor.js';

const ARCHIVO = process.env.MOCHILA_ARCHIVO || 'data/memoria.json';
export const PRESUPUESTO = Number(process.env.MOCHILA_PRESUPUESTO) || 120; // tokens de memoria por turno
export const MODELO = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
export const CHAT_DEFECTO = 'principal';
const VENTANA = 2; // turnos recientes que se envían tal cual (memoria de corto plazo)
const UMBRAL_LARGO = 250; // tokens: un mensaje más largo se comprime con TextRank antes de enviarlo

// El ahorro no viene de recortar texto sino de cambiar CÓMO responde (acuse corto si solo dan datos,
// sin repetir lo dicho) y CÓMO extrae (líneas "hecho|claves|f|id|a" en vez de objetos JSON).
// El largo, el tono y el nivel no son fijos: dependen del PERFIL que la IA deduce y va ajustando.
// Ojo: una versión más corta (~146 tok) perdió recuerdos críticos (nombre, alergia); no recortar más.
const SISTEMA = `Asistente con memoria que se adapta a cada persona. Español.
Recibes PERFIL, RECUERDOS ("[id] hecho") y MENSAJE. Devuelve JSON: r=respuesta, m=hechos nuevos del MENSAJE, p=perfil.
r: ajusta largo, tono, nivel técnico y formato al PERFIL (sin perfil: breve y directo). Si el MENSAJE solo aporta datos, acuse corto. No repitas lo que el usuario dijo.
p: deduce quién es y cómo prefiere las respuestas por lo que pide, pregunta, cómo escribe y los documentos que envía. Solo si cambia su rol, su nivel o el estilo de respuesta que quiere, devuelve el PERFIL completo reescrito (máx. 25 palabras); los datos personales sueltos van en m, no aquí. Si no cambia, "".
m: solo hechos duraderos (datos, gustos, decisiones, restricciones, metas), uno por ítem con formato "hecho|claves|f|id|a":
- hecho: frase mínima en 3ª persona sin sujeto ("es vegetariana", "vive en Bogotá").
- claves: 4-6 palabras con que se preguntaría por él: sinónimos, categoría y el verbo en 1ª persona (vivo, trabajo, tengo, dónde).
- f: 1 SOLO para nombre, alergias, dieta (vegetariana, vegana, intolerancias), condiciones de salud y reglas que impone el usuario. Todo lo demás 0.
- id: id del recuerdo que corrige, si no 0.
- a: g (global: datos de la persona válidos en cualquier chat: nombre, salud, trabajo, ciudad, gustos) o l (local: contexto que solo sirve en este chat: documento pegado, tarea actual, estados pasajeros).
Sin hechos nuevos: m=[]. Si dos recuerdos chocan, vale el de id mayor.`;

const ESQUEMA = {
  type: 'object',
  properties: { r: { type: 'string' }, m: { type: 'array', items: { type: 'string' } }, p: { type: 'string' } },
  required: ['r', 'm', 'p'],
};

/** "hecho|claves|f|id|a" → { texto, claves, fijado, reemplaza, ambito }. Tolera campos que falten. */
export function leerHecho(linea) {
  const [texto = '', claves = '', f = '0', id = '0', a = 'g'] = String(linea).split('|').map((x) => x.trim());
  return {
    texto,
    claves,
    fijado: f === '1',
    reemplaza: Number.parseInt(id, 10) || 0,
    ambito: a.toLowerCase() === 'l' ? 'local' : 'global',
  };
}

// --- Persistencia --------------------------------------------------------
function cargar() {
  try {
    const datos = JSON.parse(readFileSync(ARCHIVO, 'utf8'));
    return Array.isArray(datos)
      ? datos.map((m) => ({ ...m, ambito: m.ambito === 'local' ? 'local' : 'global' }))
      : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw new Error(`No se pudo leer ${ARCHIVO}: ${err.message}`); // no pisar una memoria corrupta
  }
}
function guardar() {
  mkdirSync(dirname(ARCHIVO), { recursive: true });
  writeFileSync(ARCHIVO, JSON.stringify(memorias, null, 2));
}

export const memorias = cargar();
const historiales = new Map([[CHAT_DEFECTO, []]]); // historial por chat (solo se envían los últimos VENTANA)

function obtenerHistorial(chatId = CHAT_DEFECTO) {
  const id = chatId || CHAT_DEFECTO;
  if (!historiales.has(id)) historiales.set(id, []);
  return historiales.get(id);
}

/** Lista los chats activos en memoria con la cantidad de mensajes de cada historial. */
export function listarChats() {
  return Array.from(historiales, ([id, h]) => ({ id, mensajes: h.length }));
}

// Perfil adaptativo: quién es el usuario y cómo le gusta que le respondan. Lo reescribe la IA cuando cambia.
const ARCHIVO_PERFIL = ARCHIVO.replace(/\.json$/, '') + '.perfil.json';
let perfil = (() => {
  try { return String(JSON.parse(readFileSync(ARCHIVO_PERFIL, 'utf8')).texto ?? ''); } catch { return ''; }
})();
export const perfilActual = () => perfil;
function guardarPerfil(texto) {
  perfil = texto;
  mkdirSync(dirname(ARCHIVO_PERFIL), { recursive: true });
  writeFileSync(ARCHIVO_PERFIL, JSON.stringify({ texto, actualizado: new Date().toISOString() }, null, 2));
}

// --- Turnos ----------------------------------------------------------------
// Solo se añade cuando el mensaje traía un documento: separa hechos locales del documento de datos personales globales.
const NOTA_DOCUMENTO = '\n\n(El MENSAJE incluye un documento: en m guarda los hechos clave del documento con ámbito local (a=l) y los hechos personales del usuario con ámbito global (a=g); usa el tipo de documento para deducir el perfil.)';

function armarMensaje(recuerdos, mensaje, esDocumento = false) {
  const lista = recuerdos.map((m) => `[${m.id}] ${m.texto}`).join('\n') || '(ninguno)';
  const texto = `PERFIL: ${perfil || '(aún no hay)'}\n\nRECUERDOS:\n${lista}\n\nMENSAJE: ${mensaje}`;
  return { role: 'user', parts: [{ text: texto + (esDocumento ? NOTA_DOCUMENTO : '') }] };
}

export function leerJSON(texto) {
  try {
    const d = JSON.parse(texto);
    return {
      respuesta: String(d.r ?? ''),
      recuerdos: Array.isArray(d.m) ? d.m.map(leerHecho) : [],
      perfil: String(d.p ?? '').trim().slice(0, 300), // tope por si el modelo se extiende
    };
  } catch {
    return { respuesta: texto, recuerdos: [], perfil: '' }; // si el modelo no devuelve JSON, al menos responde
  }
}

// Frases donde el usuario habla de sí mismo: nunca se comprimen (son lo que la memoria debe guardar).
const PRIMERA_PERSONA = /(^|[^\p{L}])(yo|me|mi|mis|soy|tengo|estoy|vivo|trabajo|estudio|prefiero|quiero|necesito)(?=[^\p{L}]|$)/iu;

/**
 * Mensajes largos (un documento pegado): se quedan las frases clave con TextRank + MMR.
 * Siempre se conservan la última frase (suele ser la pregunta) y las frases en primera persona.
 */
export function compactarMensaje(mensaje) {
  if (estimarTokens(mensaje) <= UMBRAL_LARGO) return { texto: mensaje, compresion: null };
  const lista = frases(mensaje);
  const pregunta = lista.at(-1) ?? '';
  const c = comprimir(mensaje, pregunta, UMBRAL_LARGO);
  const ultima = c.frases.length - 1;
  const quedan = c.frases.filter((f) => f.elegida || f.i === ultima || PRIMERA_PERSONA.test(f.texto));
  const texto = quedan.map((f) => f.texto).join(' '); // en el orden original
  return {
    texto,
    compresion: {
      frases: lista.length,
      elegidas: quedan.length,
      tokensOriginal: c.tokensOriginal,
      tokensComprimido: estimarTokens(texto),
      ahorro: Math.round((1 - estimarTokens(texto) / c.tokensOriginal) * 100),
    },
  };
}

/** modo 'mochila' = mensaje compactado + selección con presupuesto + ventana corta; 'todo' = todo sin filtrar. */
async function preguntar(original, modo = 'mochila', chatId = CHAT_DEFECTO) {
  const id = chatId || CHAT_DEFECTO;
  const { texto: mensaje, compresion } = modo === 'mochila' ? compactarMensaje(original) : { texto: original, compresion: null };
  const seleccion = modo === 'mochila'
    ? seleccionar(memorias, mensaje, PRESUPUESTO, id)
    : { usados: memorias.filter((m) => !m.archivado), descartados: [] };
  const historial = historiales.get(id) ?? [];
  const previos = modo === 'mochila' ? historial.slice(-VENTANA * 2) : historial;
  const { texto, tokens } = await llamarGemini([...previos, armarMensaje(seleccion.usados, mensaje, Boolean(compresion))], {
    sistema: SISTEMA,
    esquema: ESQUEMA,
  });
  return { ...leerJSON(texto), tokens, seleccion, mensaje, compresion };
}

/** Un turno normal: responde, aprende y recuerda. */
export async function conversar(mensaje, chatId = CHAT_DEFECTO) {
  const id = chatId || CHAT_DEFECTO;
  const r = await preguntar(mensaje, 'mochila', id);
  const cambios = integrar(memorias, r.recuerdos, id);
  if (cambios.agregados || cambios.actualizados) guardar();
  const perfilCambio = Boolean(r.perfil) && r.perfil !== perfil;
  if (perfilCambio) guardarPerfil(r.perfil);
  // En el historial va el mensaje ya compactado, para que los turnos siguientes no arrastren el documento entero.
  obtenerHistorial(id).push({ role: 'user', parts: [{ text: r.mensaje }] }, { role: 'model', parts: [{ text: r.respuesta }] });
  return {
    respuesta: r.respuesta,
    tokens: r.tokens,
    seleccion: r.seleccion,
    cambios,
    compresion: r.compresion,
    perfil,
    perfilCambio,
    chatId: id,
  };
}

/** Misma pregunta en los dos modos, con tokens reales de la API. No guarda nada. */
export async function comparar(mensaje, chatId = CHAT_DEFECTO) {
  const id = chatId || CHAT_DEFECTO;
  const todo = await preguntar(mensaje, 'todo', id);
  const moch = await preguntar(mensaje, 'mochila', id);
  const ahorro = todo.tokens.entrada ? Math.round((1 - moch.tokens.entrada / todo.tokens.entrada) * 100) : 0;
  return {
    sinMochila: { respuesta: todo.respuesta, tokens: todo.tokens },
    conMochila: { respuesta: moch.respuesta, tokens: moch.tokens, seleccion: moch.seleccion, compresion: moch.compresion },
    ahorroEntrada: ahorro,
    chatId: id,
  };
}

/** acción: 'fijar' (alterna), 'olvidar' (archiva) o 'recuperar'. Devuelve el recuerdo o null si no existe. */
export function cambiarEstado(id, accion) {
  const m = memorias.find((x) => x.id === Number(id));
  if (!m) return null;
  if (accion === 'fijar') m.fijado = !m.fijado;
  else m.archivado = accion === 'olvidar';
  guardar();
  return m;
}

/** Borra todos los recuerdos, la conversación reciente y el archivo JSON. No se puede deshacer. */
export function borrarTodo() {
  const borrados = memorias.length;
  memorias.length = 0; // se vacía el mismo arreglo que comparten consola y servidor
  historiales.clear();
  historiales.set(CHAT_DEFECTO, []);
  perfil = '';
  rmSync(ARCHIVO, { force: true });
  rmSync(ARCHIVO_PERFIL, { force: true });
  return { borrados };
}
