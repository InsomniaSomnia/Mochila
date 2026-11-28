// Compresor de contexto: de un texto largo, quedarse con las frases clave que caben en un presupuesto.
// Puntaje = importancia global (TextRank) + relevancia para la pregunta (BM25). Todo local, 0 tokens.
import { tfidfVectors, textRank, mmrSelect } from './textrank.js';
import { terminos, bm25, estimarTokens } from './mochila.js';

const PESO_PREGUNTA = 0.6; // con pregunta, pesa más lo relevante que lo central

/** Parte un texto en frases (Intl.Segmenter entiende abreviaturas y signos del español). */
export function frases(texto) {
  const seg = new Intl.Segmenter('es', { granularity: 'sentence' });
  return [...seg.segment(texto)].map((s) => s.segment.trim()).filter(Boolean);
}

const normalizar = (xs) => {
  const max = Math.max(...xs, 0);
  return xs.map((x) => (max > 0 ? x / max : 0));
};

/**
 * @param {string} texto  texto largo
 * @param {string} [pregunta]  si se da, prioriza lo relevante para ella
 * @param {number} [presupuesto]  tokens máximos del contexto comprimido
 */
export function comprimir(texto, pregunta = '', presupuesto = 300) {
  const lista = frases(texto);
  const bolsas = lista.map(terminos);
  const vecs = tfidfVectors(bolsas);
  const global = normalizar(textRank(vecs));
  const q = terminos(pregunta);
  const local = q.length ? normalizar(bm25(q, bolsas)) : lista.map(() => 0);
  const puntajes = lista.map((_, i) => (q.length ? (1 - PESO_PREGUNTA) * global[i] + PESO_PREGUNTA * local[i] : global[i]));

  // MMR da el orden de preferencia; se llena el presupuesto saltando lo que no cabe.
  const orden = mmrSelect(puntajes, vecs, lista.length);
  const elegida = new Set();
  let usados = 0;
  for (const i of orden) {
    const t = estimarTokens(lista[i]);
    if (usados + t <= presupuesto) {
      elegida.add(i);
      usados += t;
    }
  }

  const detalle = lista.map((texto, i) => ({
    i,
    texto,
    tokens: estimarTokens(texto),
    global: +global[i].toFixed(2),
    local: +local[i].toFixed(2),
    puntaje: +puntajes[i].toFixed(2),
    elegida: elegida.has(i),
  }));
  const tokensOriginal = estimarTokens(texto);
  return {
    contexto: detalle.filter((f) => f.elegida).map((f) => f.texto).join(' '), // en el orden original
    frases: detalle,
    tokensOriginal,
    tokensComprimido: usados,
    ahorro: tokensOriginal ? Math.round((1 - usados / tokensOriginal) * 100) : 0,
  };
}
