// Núcleo del agente con MOCHILA, compartido por la consola (agente.js) y la web (servidor.js).
// En cada turno: MOCHILA elige recuerdos (local, 0 tokens) → una sola llamada a Gemini responde
// Y extrae los hechos nuevos (JSON) → se integran en la memoria sin duplicar.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { llamarGemini } from './gemini.js';
import { seleccionar, integrar } from './mochila.js';

const ARCHIVO = process.env.MOCHILA_ARCHIVO || 'data/memoria.json';
export const PRESUPUESTO = Number(process.env.MOCHILA_PRESUPUESTO) || 120; // tokens de memoria por turno
export const MODELO = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const VENTANA = 2; // turnos recientes que se envían tal cual (memoria de corto plazo)

const SISTEMA = `Eres un asistente con memoria a largo plazo. Responde en español, breve y útil.
El usuario te envía RECUERDOS (lo que sabes de él, "[id] texto") y su MENSAJE.
Además de responder, en "recuerdos" extrae SOLO hechos nuevos y duraderos del MENSAJE (datos personales, preferencias, decisiones, restricciones, metas), cada uno en una frase corta en tercera persona ("El usuario ...").
fijado=true solo para lo que nunca debe olvidarse (nombre, alergias, reglas, restricciones).
En "claves" escribe 5-10 palabras sueltas con las que alguien preguntaría por ese hecho: sinónimos, la categoría y formas del verbo (ej.: "vivo vive vivir ciudad residencia donde ubicación").
Si un hecho corrige un recuerdo, pon su id en "reemplaza"; si no, 0. Si no hay hechos nuevos, lista vacía.
Si dos recuerdos se contradicen, vale el de id mayor (es más reciente).`;

const ESQUEMA = {
  type: 'object',
  properties: {
    respuesta: { type: 'string' },
    recuerdos: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          texto: { type: 'string' },
          claves: { type: 'string' },
          fijado: { type: 'boolean' },
          reemplaza: { type: 'integer' },
        },
        required: ['texto', 'claves', 'fijado', 'reemplaza'],
      },
    },
  },
  required: ['respuesta', 'recuerdos'],
};

// --- Persistencia --------------------------------------------------------
function cargar() {
  try {
    return JSON.parse(readFileSync(ARCHIVO, 'utf8'));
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
const historial = []; // turnos completos (solo se envían los últimos VENTANA)

// --- Turnos ----------------------------------------------------------------
function armarMensaje(recuerdos, mensaje) {
  const lista = recuerdos.map((m) => `[${m.id}] ${m.texto}`).join('\n') || '(ninguno)';
  return { role: 'user', parts: [{ text: `RECUERDOS:\n${lista}\n\nMENSAJE: ${mensaje}` }] };
}

function leerJSON(texto) {
  try {
    const d = JSON.parse(texto);
    return { respuesta: String(d.respuesta ?? ''), recuerdos: Array.isArray(d.recuerdos) ? d.recuerdos : [] };
  } catch {
    return { respuesta: texto, recuerdos: [] }; // si el modelo no devuelve JSON, al menos responde
  }
}

/** modo 'mochila' = selección con presupuesto + ventana corta; 'todo' = toda la memoria + todo el historial. */
async function preguntar(mensaje, modo = 'mochila') {
  const seleccion = modo === 'mochila'
    ? seleccionar(memorias, mensaje, PRESUPUESTO)
    : { usados: memorias.filter((m) => !m.archivado), descartados: [] };
  const previos = modo === 'mochila' ? historial.slice(-VENTANA * 2) : historial;
  const { texto, tokens } = await llamarGemini([...previos, armarMensaje(seleccion.usados, mensaje)], {
    sistema: SISTEMA,
    esquema: ESQUEMA,
  });
  return { ...leerJSON(texto), tokens, seleccion };
}

/** Un turno normal: responde, aprende y recuerda. */
export async function conversar(mensaje) {
  const r = await preguntar(mensaje);
  const cambios = integrar(memorias, r.recuerdos);
  if (cambios.agregados || cambios.actualizados) guardar();
  historial.push({ role: 'user', parts: [{ text: mensaje }] }, { role: 'model', parts: [{ text: r.respuesta }] });
  return { respuesta: r.respuesta, tokens: r.tokens, seleccion: r.seleccion, cambios };
}

/** Misma pregunta en los dos modos, con tokens reales de la API. No guarda nada. */
export async function comparar(mensaje) {
  const todo = await preguntar(mensaje, 'todo');
  const moch = await preguntar(mensaje, 'mochila');
  const ahorro = todo.tokens.entrada ? Math.round((1 - moch.tokens.entrada / todo.tokens.entrada) * 100) : 0;
  return {
    sinMochila: { respuesta: todo.respuesta, tokens: todo.tokens },
    conMochila: { respuesta: moch.respuesta, tokens: moch.tokens, seleccion: moch.seleccion },
    ahorroEntrada: ahorro,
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
