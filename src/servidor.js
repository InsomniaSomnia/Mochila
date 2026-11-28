// Servidor HTTP sin dependencias: sirve la página básica y la API JSON para el frontend.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import {
  memorias, PRESUPUESTO, MODELO, CHAT_DEFECTO,
  listarChats, conversar, comparar, cambiarEstado, borrarTodo, perfilActual,
} from './nucleo.js';
import { manejarContexto } from '../contexto/rutas.js';

const PUERTO = Number(process.env.PUERTO) || 3000;
const HOST = process.env.HOST || '127.0.0.1'; // solo esta máquina; usa 0.0.0.0 para la red local
const ORIGEN = process.env.CORS_ORIGIN || '*'; // origen del frontend de los compañeros (p. ej. http://localhost:5173)
const MAX_CUERPO = 100_000; // bytes
const MAX_MENSAJE = 20_000; // caracteres (los largos se comprimen con TextRank)
const MAX_CHAT_ID = 64; // caracteres
const PAGINA = readFileSync(new URL('../public/index.html', import.meta.url));

function responder(res, estado, datos) {
  res.writeHead(estado, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(datos));
}

async function leerCuerpo(req) {
  let cuerpo = '';
  for await (const trozo of req) {
    cuerpo += trozo;
    if (cuerpo.length > MAX_CUERPO) throw Object.assign(new Error('Cuerpo demasiado grande'), { estado: 413 });
  }
  try {
    return JSON.parse(cuerpo || '{}');
  } catch {
    throw Object.assign(new Error('JSON inválido'), { estado: 400 });
  }
}

/** Valida chatId (string no vacío de hasta 64 caracteres) o usa el chat por defecto. */
function normalizarChatId(valor) {
  if (typeof valor !== 'string') return CHAT_DEFECTO;
  const limpio = valor.trim();
  if (!limpio || limpio.length > MAX_CHAT_ID) return CHAT_DEFECTO;
  return limpio;
}

/** Valida { mensaje, chatId? } en el cuerpo. */
async function leerEntrada(req) {
  const { mensaje, chatId } = await leerCuerpo(req);
  if (typeof mensaje !== 'string' || !mensaje.trim()) {
    throw Object.assign(new Error('Falta "mensaje" (texto)'), { estado: 400 });
  }
  if (mensaje.length > MAX_MENSAJE) {
    throw Object.assign(new Error(`"mensaje" supera ${MAX_MENSAJE} caracteres`), { estado: 400 });
  }
  return { mensaje: mensaje.trim(), chatId: normalizarChatId(chatId) };
}

const servidor = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', ORIGEN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.writeHead(204).end();

  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  if (await manejarContexto(req, res, pathname)) return; // compresor (añadido C) en /contexto
  try {
    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(PAGINA);
    }
    if (req.method === 'GET' && pathname === '/api/chats') {
      return responder(res, 200, listarChats());
    }
    if (req.method === 'GET' && pathname === '/api/estado') {
      const chatId = normalizarChatId(searchParams.get('chatId'));
      return responder(res, 200, { modelo: MODELO, presupuesto: PRESUPUESTO, perfil: perfilActual(), chatId, memorias });
    }
    if (req.method === 'POST' && pathname === '/api/chat') {
      const { mensaje, chatId } = await leerEntrada(req);
      return responder(res, 200, await conversar(mensaje, chatId));
    }
    if (req.method === 'POST' && pathname === '/api/comparar') {
      const { mensaje, chatId } = await leerEntrada(req);
      return responder(res, 200, await comparar(mensaje, chatId));
    }
    if (req.method === 'DELETE' && pathname === '/api/memoria') {
      return responder(res, 200, borrarTodo());
    }
    const ruta = pathname.match(/^\/api\/memoria\/(\d+)\/(fijar|olvidar|recuperar)$/);
    if (req.method === 'POST' && ruta) {
      const m = cambiarEstado(ruta[1], ruta[2]);
      return m ? responder(res, 200, m) : responder(res, 404, { error: `No existe el recuerdo ${ruta[1]}` });
    }
    responder(res, 404, { error: 'Ruta no encontrada' });
  } catch (err) {
    // Errores de Gemini (cuota, clave) → 502; errores de la petición → su estado
    responder(res, err.estado || 502, { error: err.message });
  }
});

servidor.listen(PUERTO, HOST, () => {
  console.log(`MOCHILA web en http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PUERTO}`);
});
