// Chatbot de consola con Gemini. Envía todo el historial en cada turno (memoria "ingenua"),
// así se ve cómo crecen los tokens de entrada: es la línea base que MOCHILA debe mejorar.
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { llamarGemini } from './gemini.js';

const rl = readline.createInterface({ input, output });
const historial = [];
let acumulado = 0;

console.log(`Chat con ${process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite'}. Escribe "salir" para terminar.\n`);

let cerrado = false;
rl.on('close', () => { cerrado = true; });
const preguntar = () => { if (!cerrado) rl.prompt(); };

rl.setPrompt('Tú: ');
preguntar();
// for await encola las líneas que llegan mientras esperamos a Gemini y termina limpio con Ctrl+D
for await (const linea of rl) {
  const mensaje = linea.trim();
  if (mensaje.toLowerCase() === 'salir') break;
  if (!mensaje) { preguntar(); continue; }

  historial.push({ role: 'user', parts: [{ text: mensaje }] });
  try {
    const { texto, tokens } = await llamarGemini(historial);
    historial.push({ role: 'model', parts: [{ text: texto }] });
    acumulado += tokens.total;
    console.log(`\nIA: ${texto}\n`);
    console.log(
      `   [tokens] entrada ${tokens.entrada} · salida ${tokens.salida} · ` +
        `razonamiento ${tokens.razonamiento} · total ${tokens.total} · acumulado ${acumulado}\n`
    );
  } catch (err) {
    historial.pop(); // el turno falló: no lo dejamos en la memoria
    console.error(`\n[error] ${err.message}\n`);
  }
  preguntar();
}

rl.close();
