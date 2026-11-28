// Programa aparte (añadido C): prioriza las partes clave de un texto largo antes de enviarlo al LLM.
// Algoritmos portados de spider-crawler (TextRank + MMR). También está montado en el servidor principal en /contexto.
import { createServer } from 'node:http';
import { manejarContexto, PAGINA_CONTEXTO } from './rutas.js';

const PUERTO = Number(process.env.PUERTO_CONTEXTO) || 3001;
const HOST = process.env.HOST || '127.0.0.1';

const servidor = createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (req.method === 'GET' && pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(PAGINA_CONTEXTO);
  }
  if (await manejarContexto(req, res, pathname)) return;
  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'Ruta no encontrada' }));
});

servidor.listen(PUERTO, HOST, () => console.log(`Compresor de contexto en http://${HOST}:${PUERTO}`));
