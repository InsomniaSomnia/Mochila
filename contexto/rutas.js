// Rutas del compresor de contexto (añadido C). Las usan su servidor propio (contexto/servidor.js)
// y el servidor principal de MOCHILA (src/servidor.js), para tener todo en una sola URL.
import { readFileSync } from 'node:fs';
import { comprimir } from '../src/compresor.js';
import { llamarGemini } from '../src/gemini.js';

const MAX_CUERPO = 300_000; // bytes
const MAX_TEXTO = 100_000; // caracteres
export const PAGINA_CONTEXTO = readFileSync(new URL('./index.html', import.meta.url));
const SISTEMA = 'Responde en español, breve, usando solo el CONTEXTO. Si la respuesta no está en él, dilo.';

const fallo = (estado, mensaje) => Object.assign(new Error(mensaje), { estado });

function responder(res, estado, datos) {
  res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(datos));
}

/** Lee y valida { texto, pregunta?, presupuesto? }. */
async function leerEntrada(req, exigePregunta) {
  let cuerpo = '';
  for await (const trozo of req) {
    cuerpo += trozo;
    if (cuerpo.length > MAX_CUERPO) throw fallo(413, 'Cuerpo demasiado grande');
  }
  let d;
  try { d = JSON.parse(cuerpo || '{}'); } catch { throw fallo(400, 'JSON inválido'); }
  const texto = typeof d.texto === 'string' ? d.texto.trim() : '';
  const pregunta = typeof d.pregunta === 'string' ? d.pregunta.trim().slice(0, 500) : '';
  const presupuesto = Math.min(Math.max(Number(d.presupuesto) || 300, 20), 20_000);
  if (!texto) throw fallo(400, 'Falta "texto"');
  if (texto.length > MAX_TEXTO) throw fallo(400, `"texto" supera ${MAX_TEXTO} caracteres`);
  if (exigePregunta && !pregunta) throw fallo(400, 'Falta "pregunta"');
  return { texto, pregunta, presupuesto };
}

const preguntar = (contexto, pregunta) =>
  llamarGemini([{ role: 'user', parts: [{ text: `CONTEXTO:\n${contexto}\n\nPREGUNTA: ${pregunta}` }] }], { sistema: SISTEMA });

/** Atiende la ruta si es del compresor y devuelve true; si no, false para que siga el servidor que la llama. */
export async function manejarContexto(req, res, pathname) {
  try {
    if (req.method === 'GET' && pathname === '/contexto') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(PAGINA_CONTEXTO);
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/comprimir') {
      const { texto, pregunta, presupuesto } = await leerEntrada(req, false);
      responder(res, 200, comprimir(texto, pregunta, presupuesto));
      return true;
    }
    if (req.method === 'POST' && pathname === '/api/preguntar') {
      const { texto, pregunta, presupuesto } = await leerEntrada(req, true);
      const c = comprimir(texto, pregunta, presupuesto);
      const completo = await preguntar(texto, pregunta);
      const comprimido = await preguntar(c.contexto, pregunta);
      const ahorro = completo.tokens.entrada ? Math.round((1 - comprimido.tokens.entrada / completo.tokens.entrada) * 100) : 0;
      responder(res, 200, { ...c, completo, comprimido, ahorroEntrada: ahorro });
      return true;
    }
  } catch (err) {
    responder(res, err.estado || 502, { error: err.message });
    return true;
  }
  return false;
}
