// MVP de consola: agente con memoria a largo plazo gestionada por MOCHILA.
// En cada turno: MOCHILA elige recuerdos (local, 0 tokens) → una sola llamada a Gemini responde
// Y extrae los hechos nuevos (JSON) → se integran en la memoria sin duplicar.
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { llamarGemini } from './gemini.js';
import { seleccionar, integrar } from './mochila.js';

const ARCHIVO = process.env.MOCHILA_ARCHIVO || 'data/memoria.json';
const PRESUPUESTO = Number(process.env.MOCHILA_PRESUPUESTO) || 120; // tokens de memoria por turno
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

const memorias = cargar();
const historial = []; // turnos completos (solo se envían los últimos VENTANA)

// --- Un turno de conversación -------------------------------------------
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
  const sel = modo === 'mochila'
    ? seleccionar(memorias, mensaje, PRESUPUESTO)
    : { usados: memorias.filter((m) => !m.archivado), descartados: [] };
  const previos = modo === 'mochila' ? historial.slice(-VENTANA * 2) : historial;
  const { texto, tokens } = await llamarGemini([...previos, armarMensaje(sel.usados, mensaje)], {
    sistema: SISTEMA,
    esquema: ESQUEMA,
  });
  return { ...leerJSON(texto), tokens, sel };
}

function resumenSeleccion(sel) {
  const activas = memorias.filter((m) => !m.archivado).length;
  const porRazon = {};
  for (const d of sel.descartados) porRazon[d.razon] = (porRazon[d.razon] || 0) + 1;
  const desc = Object.entries(porRazon).map(([r, n]) => `${r} ${n}`).join(', ') || 'ninguno';
  return `   [mochila] ${sel.usados.length}/${activas} recuerdos (~${sel.tokensUsados} de ~${sel.tokensTotales} tok) · descartados: ${desc}`;
}

const lineaTokens = (t) =>
  `entrada ${t.entrada} · salida ${t.salida} · razonamiento ${t.razonamiento} · total ${t.total}`;

async function conversar(mensaje) {
  const r = await preguntar(mensaje);
  const cambios = integrar(memorias, r.recuerdos);
  if (cambios.agregados || cambios.actualizados) guardar();
  historial.push({ role: 'user', parts: [{ text: mensaje }] }, { role: 'model', parts: [{ text: r.respuesta }] });

  console.log(`\nIA: ${r.respuesta}\n`);
  console.log(resumenSeleccion(r.sel));
  console.log(`   [tokens]  ${lineaTokens(r.tokens)}`);
  if (cambios.agregados || cambios.actualizados) {
    console.log(`   [memoria] +${cambios.agregados} nuevos, ${cambios.actualizados} actualizados`);
  }
  console.log();
}

/** Misma pregunta en los dos modos, con tokens reales de la API. No guarda nada. */
async function comparar(mensaje) {
  const todo = await preguntar(mensaje, 'todo');
  const moch = await preguntar(mensaje, 'mochila');
  const ahorro = todo.tokens.entrada ? Math.round((1 - moch.tokens.entrada / todo.tokens.entrada) * 100) : 0;
  console.log(`\n── Sin MOCHILA (toda la memoria + todo el historial)\n   ${lineaTokens(todo.tokens)}\n   IA: ${todo.respuesta}`);
  console.log(`── Con MOCHILA\n   ${lineaTokens(moch.tokens)}\n   IA: ${moch.respuesta}`);
  console.log(`${resumenSeleccion(moch.sel)}\n── Ahorro en tokens de entrada: ${ahorro}%\n`);
}

// --- Comandos ------------------------------------------------------------
const AYUDA = `Comandos:
  /memoria            lista los recuerdos
  /fijar <id>         fija o suelta un recuerdo (los fijados nunca se descartan)
  /olvidar <id>       archiva un recuerdo (no se borra)
  /recuperar <id>     lo saca del archivo
  /comparar <texto>   misma pregunta sin y con MOCHILA (tokens reales)
  /ayuda · salir`;

function porId(arg) {
  const m = memorias.find((x) => x.id === Number(arg));
  if (!m) console.log(`No existe el recuerdo ${arg}. Usa /memoria.\n`);
  return m;
}

async function comando(linea) {
  const [cmd, ...resto] = linea.split(' ');
  const arg = resto.join(' ').trim();
  switch (cmd) {
    case '/memoria':
      if (!memorias.length) console.log('(memoria vacía)');
      for (const m of memorias) {
        console.log(`  [${m.id}] ${m.fijado ? '📌 ' : ''}${m.archivado ? '(archivado) ' : ''}${m.texto}`);
      }
      return console.log();
    case '/fijar': {
      const m = porId(arg);
      if (m) { m.fijado = !m.fijado; guardar(); console.log(`[${m.id}] ${m.fijado ? 'fijado' : 'suelto'}\n`); }
      return;
    }
    case '/olvidar':
    case '/recuperar': {
      const m = porId(arg);
      if (m) { m.archivado = cmd === '/olvidar'; guardar(); console.log(`[${m.id}] ${m.archivado ? 'archivado' : 'recuperado'}\n`); }
      return;
    }
    case '/comparar':
      return arg ? comparar(arg) : console.log('Uso: /comparar <pregunta>\n');
    default:
      return console.log(`${AYUDA}\n`);
  }
}

// --- Bucle de consola ----------------------------------------------------
const rl = readline.createInterface({ input, output });
let cerrado = false;
rl.on('close', () => { cerrado = true; });
const prompt = () => { if (!cerrado) rl.prompt(); };

console.log(`MOCHILA · ${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'} · ${memorias.length} recuerdos · presupuesto ${PRESUPUESTO} tok`);
console.log('Escribe /ayuda para ver los comandos.\n');
rl.setPrompt('Tú: ');
prompt();

for await (const linea of rl) {
  const texto = linea.trim();
  if (texto.toLowerCase() === 'salir') break;
  try {
    if (!texto) { /* nada */ } else if (texto.startsWith('/')) await comando(texto);
    else await conversar(texto);
  } catch (err) {
    console.error(`\n[error] ${err.message}\n`);
  }
  prompt();
}
rl.close();
