// MOCHILA: decide qué recuerdos entran al contexto con un presupuesto de tokens.
// Todo es local (0 tokens): BM25 + grafo TF-IDF/TextRank + vecindad para relevancia, Jaccard para redundancia.
import { tfidfVectors, cosine, textRank } from './textrank.js';

// Palabras vacías en español (ya sin tildes) que no aportan a la búsqueda.
const VACIAS = new Set(
  ('de la que el en y a los se del las un por con no una su para es al lo como mas o pero sus le ya ' +
    'fue este ha si porque esta son entre cuando muy sin sobre tambien me hasta hay donde quien desde ' +
    'todo nos durante todos uno les ni contra otros ese eso ante ellos e esto mi antes algunos unos yo ' +
    'otro otras otra tanto esa estos mucho nada muchos cual poco ella estas algo mis tu te ti tus ' +
    'soy eres era tengo tiene usuario cual que como mi')
    .split(' ')
);

/** Estimación local de tokens (~4 caracteres por token). La cifra real sale de usageMetadata. */
export const estimarTokens = (texto) => Math.ceil(texto.length / 4);

/** Normaliza y parte un texto en términos comparables. */
export function terminos(texto) {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length > 1 && !VACIAS.has(p))
    .map(raiz);
}

// Terminaciones comunes del español (verbos y género/número), de la más larga a la más corta.
const SUFIJOS = ['iendo', 'ieron', 'amos', 'emos', 'imos', 'aron', 'ando', 'ado', 'ido', 'ar', 'er', 'ir', 'as', 'es', 'os', 'an', 'en', 'a', 'e', 'o'];

/** Raíz aproximada: quita una terminación ("vivo"/"vive"/"vivir" → "viv") y corta a 6 letras. */
export function raiz(palabra) {
  // shortcut: stemmer ligero hecho a mano; usar uno real (p. ej. Snowball) si confunde palabras
  // Primero el plural (como spider-crawler), si no "jurados" → "jurad" y "jurado" → "jur" no coinciden.
  if (palabra.length > 4 && palabra.endsWith('s') && !palabra.endsWith('ss')) palabra = palabra.slice(0, -1);
  for (const suf of SUFIJOS) {
    if (palabra.length - suf.length >= 3 && palabra.endsWith(suf)) return palabra.slice(0, -suf.length).slice(0, 6);
  }
  return palabra.slice(0, 6);
}

/** Parecido entre dos listas de términos (0 = nada, 1 = iguales). */
export function similitud(a, b) {
  const A = new Set(a);
  const B = new Set(b);
  if (!A.size || !B.size) return 0;
  let comunes = 0;
  for (const t of A) if (B.has(t)) comunes++;
  return comunes / (A.size + B.size - comunes);
}

/** Puntaje BM25 de cada documento contra la consulta. */
export function bm25(consulta, docs, k1 = 1.2, b = 0.75) {
  const N = docs.length;
  const media = docs.reduce((s, d) => s + d.length, 0) / (N || 1);
  const df = new Map();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) || 0) + 1);
  return docs.map((d) => {
    let puntaje = 0;
    for (const t of new Set(consulta)) {
      const f = d.filter((x) => x === t).length;
      if (!f) continue;
      const idf = Math.log(1 + (N - df.get(t) + 0.5) / (df.get(t) + 0.5));
      puntaje += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * d.length) / (media || 1)));
    }
    return puntaje;
  });
}

const UMBRAL_REDUNDANTE = 0.6;
const UMBRAL_ARISTA = 0.3;
const BONO_LOCAL = 0.2;
const PESO_LOCAL = 0.6;
const PESO_GLOBAL = 0.25;
const PESO_VECINDAD = 0.15;

const ambitoDe = (m) => (m.ambito === 'local' ? 'local' : 'global');
const redondear = (v) => +v.toFixed(3);

/**
 * Elige los recuerdos que caben en el presupuesto combinando relevancia local (BM25),
 * importancia global (TextRank sobre recuerdos globales) y propagación por vecindad TF-IDF.
 * Fijados siempre entran; el resto por puntaje, sin repetirse y sin pasar el presupuesto.
 * @returns {{usados: object[], descartados: object[], tokensUsados: number, tokensTotales: number}}
 */
export function seleccionar(memorias, consulta, presupuesto, chatId = 'principal') {
  const q = terminos(consulta);
  const descartados = [];
  const visibles = [];

  for (const m of memorias) {
    const ambito = ambitoDe(m);
    const tokens = estimarTokens(m.texto);
    if (m.archivado) {
      descartados.push({ ...m, ambito, local: 0, global: 0, vecindad: 0, puntaje: 0, tokens, razon: 'archivado' });
    } else if (ambito === 'local' && m.chat !== chatId) {
      descartados.push({ ...m, ambito: 'local', local: 0, global: 0, vecindad: 0, puntaje: 0, tokens, razon: 'otro chat' });
    } else {
      visibles.push(m);
    }
  }

  // Se busca en texto + claves (sinónimos que escribió el LLM al guardar); las claves nunca se envían al modelo.
  const docs = visibles.map((m) => terminos(`${m.texto} ${m.claves ?? ''}`));
  const vecsVisibles = tfidfVectors(docs);

  const bm25Crudos = bm25(q, docs);
  const maxBm25 = bm25Crudos.reduce((max, v) => (v > max ? v : max), 0);
  const bm25Norm = bm25Crudos.map((v) => (maxBm25 > 0 ? v / maxBm25 : 0));

  // TextRank sobre el grafo TF-IDF de los recuerdos globales visibles; los locales tienen global = 0.
  const globalesIdx = [];
  for (let i = 0; i < visibles.length; i++) {
    if (ambitoDe(visibles[i]) === 'global') globalesIdx.push(i);
  }
  const globalNorm = new Float64Array(visibles.length);
  if (globalesIdx.length > 0) {
    const vecsGlobales = tfidfVectors(globalesIdx.map((i) => docs[i]));
    const tr = textRank(vecsGlobales);
    const maxTr = tr.reduce((max, v) => (v > max ? v : max), 0);
    if (maxTr > 0) {
      for (let k = 0; k < globalesIdx.length; k++) {
        globalNorm[globalesIdx[k]] = tr[k] / maxTr;
      }
    }
  }

  // Vecindad: aristas >= 0.3 con un vecino de BM25 > 0 aportan w * bm25Norm[vecino] (acotado a 1).
  const vecindad = new Float64Array(visibles.length);
  for (let i = 0; i < visibles.length; i++) {
    for (let j = i + 1; j < visibles.length; j++) {
      const w = cosine(vecsVisibles.vectors[i], vecsVisibles.norms[i], vecsVisibles.vectors[j], vecsVisibles.norms[j]);
      if (w >= UMBRAL_ARISTA) {
        if (bm25Crudos[j] > 0) vecindad[i] += w * bm25Norm[j];
        if (bm25Crudos[i] > 0) vecindad[j] += w * bm25Norm[i];
      }
    }
  }
  for (let i = 0; i < visibles.length; i++) {
    if (vecindad[i] > 1) vecindad[i] = 1;
  }

  const candidatos = visibles
    .map((m, i) => {
      const ambito = ambitoDe(m);
      const local = bm25Norm[i] + (ambito === 'local' && bm25Crudos[i] > 0 ? BONO_LOCAL : 0);
      const global = globalNorm[i];
      const vec = vecindad[i];
      const puntaje = PESO_LOCAL * local + PESO_GLOBAL * global + PESO_VECINDAD * vec;
      return {
        ...m,
        ambito,
        local: redondear(local),
        global: redondear(global),
        vecindad: redondear(vec),
        puntaje: redondear(puntaje),
        tokens: estimarTokens(m.texto),
        _t: terminos(m.texto),
        _puntaje: puntaje,
        _relevante: local > 0 || vec > 0,
      };
    })
    .sort((a, b) => Boolean(b.fijado) - Boolean(a.fijado) || b._puntaje - a._puntaje || b.id - a.id); // empate: el más reciente

  const usados = [];
  let tokensUsados = 0;

  for (const c of candidatos) {
    let razon = null;
    if (!c.fijado) {
      if (!c._relevante) razon = 'irrelevante';
      else if (usados.some((u) => similitud(u._t, c._t) >= UMBRAL_REDUNDANTE)) razon = 'redundante';
      else if (tokensUsados + c.tokens > presupuesto) razon = 'presupuesto';
    }
    if (razon) descartados.push({ ...c, razon });
    else {
      usados.push(c);
      tokensUsados += c.tokens;
    }
  }

  const limpiar = ({ _t, _puntaje, _relevante, ...m }) => m;
  return {
    usados: usados.map(limpiar),
    descartados: descartados.map(limpiar),
    tokensUsados,
    tokensTotales: memorias.reduce((s, m) => s + estimarTokens(m.texto), 0),
  };
}

/**
 * Mezcla los hechos nuevos en la memoria (muta `memorias`).
 * Si el LLM dice que corrige un recuerdo, lo reemplaza; si es casi igual a uno existente, no lo duplica.
 * Promueve un recuerdo local a global si reaparece en otro chat o llega marcado como global.
 * @returns {{agregados: number, actualizados: number, ignorados: number}}
 */
export function integrar(memorias, nuevos, chatId = 'principal') {
  const r = { agregados: 0, actualizados: 0, ignorados: 0 };
  for (const n of nuevos) {
    const texto = String(n.texto ?? '').trim();
    if (!texto) continue;
    const ambitoNuevo = n.ambito === 'local' ? 'local' : 'global';
    const chatNuevo = n.chat ?? chatId;
    const objetivo =
      memorias.find((m) => n.reemplaza && m.id === n.reemplaza) ||
      memorias.find((m) => similitud(terminos(m.texto), terminos(texto)) >= UMBRAL_REDUNDANTE);

    if (objetivo) {
      const ambitoObjetivo = ambitoDe(objetivo);
      const promover =
        ambitoObjetivo === 'local' &&
        (ambitoNuevo === 'global' || (Boolean(objetivo.chat) && objetivo.chat !== chatNuevo));
      if (objetivo.texto === texto && !promover) {
        r.ignorados++;
        continue;
      }
      objetivo.texto = texto; // el dato nuevo gana
      objetivo.claves = String(n.claves ?? objetivo.claves ?? '');
      objetivo.fijado = objetivo.fijado || Boolean(n.fijado);
      objetivo.archivado = false;
      if (promover) objetivo.ambito = 'global';
      else if (!objetivo.ambito) objetivo.ambito = ambitoObjetivo;
      r.actualizados++;
    } else {
      const id = memorias.reduce((max, m) => Math.max(max, m.id), 0) + 1;
      memorias.push({
        id,
        texto,
        claves: String(n.claves ?? ''),
        fijado: Boolean(n.fijado),
        archivado: false,
        ambito: ambitoNuevo,
        chat: chatNuevo,
        creado: new Date().toISOString(),
      });
      r.agregados++;
    }
  }
  return r;
}
