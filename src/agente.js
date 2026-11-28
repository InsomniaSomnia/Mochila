// Interfaz de consola del agente con MOCHILA. La lógica vive en nucleo.js.
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { memorias, PRESUPUESTO, MODELO, conversar, comparar, cambiarEstado, borrarTodo, perfilActual } from './nucleo.js';

function resumenSeleccion(sel) {
  const activas = memorias.filter((m) => !m.archivado).length;
  const porRazon = {};
  for (const d of sel.descartados) porRazon[d.razon] = (porRazon[d.razon] || 0) + 1;
  const desc = Object.entries(porRazon).map(([r, n]) => `${r} ${n}`).join(', ') || 'ninguno';
  return `   [mochila] ${sel.usados.length}/${activas} recuerdos (~${sel.tokensUsados} de ~${sel.tokensTotales} tok) · descartados: ${desc}`;
}

const lineaCompresion = (c) =>
  `   [texto largo] ${c.elegidas}/${c.frases} frases clave (~${c.tokensComprimido} de ~${c.tokensOriginal} tok, −${c.ahorro} %)`;

const lineaTokens = (t) =>
  `entrada ${t.entrada} · salida ${t.salida} · razonamiento ${t.razonamiento} · total ${t.total}`;

async function turno(mensaje) {
  const r = await conversar(mensaje);
  console.log(`\nIA: ${r.respuesta}\n`);
  if (r.perfilCambio) console.log(`   [perfil]  ${r.perfil}`);
  if (r.compresion) console.log(lineaCompresion(r.compresion));
  console.log(resumenSeleccion(r.seleccion));
  console.log(`   [tokens]  ${lineaTokens(r.tokens)}`);
  if (r.cambios.agregados || r.cambios.actualizados) {
    console.log(`   [memoria] +${r.cambios.agregados} nuevos, ${r.cambios.actualizados} actualizados`);
  }
  console.log();
}

async function turnoComparar(mensaje) {
  const r = await comparar(mensaje);
  console.log(`\n── Sin MOCHILA (toda la memoria + todo el historial)\n   ${lineaTokens(r.sinMochila.tokens)}\n   IA: ${r.sinMochila.respuesta}`);
  console.log(`── Con MOCHILA\n   ${lineaTokens(r.conMochila.tokens)}\n   IA: ${r.conMochila.respuesta}`);
  console.log(`${resumenSeleccion(r.conMochila.seleccion)}\n── Ahorro en tokens de entrada: ${r.ahorroEntrada}%\n`);
}

const AYUDA = `Comandos:
  /memoria            lista los recuerdos
  /perfil             muestra el perfil que la IA ha deducido de ti
  /fijar <id>         fija o suelta un recuerdo (los fijados nunca se descartan)
  /olvidar <id>       archiva un recuerdo (no se borra)
  /recuperar <id>     lo saca del archivo
  /comparar <texto>   misma pregunta sin y con MOCHILA (tokens reales)
  /borrar             borra TODOS los recuerdos y el archivo JSON
  /ayuda · salir`;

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
    case '/fijar':
    case '/olvidar':
    case '/recuperar': {
      const m = cambiarEstado(arg, cmd.slice(1));
      if (!m) return console.log(`No existe el recuerdo ${arg}. Usa /memoria.\n`);
      const estado = cmd === '/fijar' ? (m.fijado ? 'fijado' : 'suelto') : m.archivado ? 'archivado' : 'recuperado';
      return console.log(`[${m.id}] ${estado}\n`);
    }
    case '/perfil':
      return console.log(`${perfilActual() || '(aún no hay perfil)'}\n`);
    case '/borrar':
      return console.log(`Memoria borrada (${borrarTodo().borrados} recuerdos).\n`);
    case '/comparar':
      return arg ? turnoComparar(arg) : console.log('Uso: /comparar <pregunta>\n');
    default:
      return console.log(`${AYUDA}\n`);
  }
}

// --- Bucle de consola ----------------------------------------------------
const rl = readline.createInterface({ input, output });
let cerrado = false;
rl.on('close', () => { cerrado = true; });
const prompt = () => { if (!cerrado) rl.prompt(); };

console.log(`MOCHILA · ${MODELO} · ${memorias.length} recuerdos · presupuesto ${PRESUPUESTO} tok`);
console.log('Escribe /ayuda para ver los comandos.\n');
rl.setPrompt('Tú: ');
prompt();

for await (const linea of rl) {
  const texto = linea.trim();
  if (texto.toLowerCase() === 'salir') break;
  try {
    if (!texto) { /* nada */ } else if (texto.startsWith('/')) await comando(texto);
    else await turno(texto);
  } catch (err) {
    console.error(`\n[error] ${err.message}\n`);
  }
  prompt();
}
rl.close();
