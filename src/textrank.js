// Portado a JavaScript desde spider-crawler (src/summarize/textrank.ts)
// https://github.com/lulu38m/spider-crawler — MIT License, Copyright (c) 2026 Lucas Moreau.
// Licencia completa en licencias/spider-crawler-MIT.txt. Cambios: TypeScript → JS, comentarios en español.
//
// TextRank (Mihalcea & Tarau, 2004): las frases son nodos, la similitud coseno TF-IDF es el peso
// de cada arista y PageRank encuentra las frases con las que el resto del texto "está de acuerdo".

/** Convierte bolsas de términos en vectores TF-IDF (cada bolsa es un "documento"). */
export function tfidfVectors(bolsas) {
  const n = bolsas.length;
  const df = new Map();
  const tfs = bolsas.map((bolsa) => {
    const tf = new Map();
    for (const t of bolsa) tf.set(t, (tf.get(t) ?? 0) + 1);
    for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    return tf;
  });
  const vectors = [];
  const norms = [];
  for (const tf of tfs) {
    const v = new Map();
    let sq = 0;
    for (const [t, c] of tf) {
      const idf = Math.log((n + 1) / ((df.get(t) ?? 0) + 0.5));
      const w = (1 + Math.log(c)) * Math.max(idf, 0.05);
      v.set(t, w);
      sq += w * w;
    }
    vectors.push(v);
    norms.push(Math.sqrt(sq));
  }
  return { vectors, norms };
}

/** Similitud coseno entre dos vectores dispersos. */
export function cosine(a, na, b, nb) {
  if (na === 0 || nb === 0) return 0;
  const [chico, grande] = a.size <= b.size ? [a, b] : [b, a];
  let dot = 0;
  for (const [t, w] of chico) {
    const o = grande.get(t);
    if (o !== undefined) dot += w * o;
  }
  return dot / (na * nb);
}

/** PageRank ponderado sobre el grafo de similitud. Un puntaje por nodo (media ≈ 1). */
export function textRank({ vectors, norms }, damping = 0.85, iteraciones = 50) {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [1];
  const aristas = Array.from({ length: n }, () => []);
  const pesoSalida = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const w = cosine(vectors[i], norms[i], vectors[j], norms[j]);
      if (w > 0.03) {
        aristas[i].push([j, w]);
        aristas[j].push([i, w]);
        pesoSalida[i] += w;
        pesoSalida[j] += w;
      }
    }
  }
  let puntajes = new Float64Array(n).fill(1);
  for (let it = 0; it < iteraciones; it++) {
    const sig = new Float64Array(n).fill(1 - damping);
    for (let j = 0; j < n; j++) {
      if (pesoSalida[j] === 0) continue;
      const parte = (damping * puntajes[j]) / pesoSalida[j];
      for (const [i, w] of aristas[j]) sig[i] += parte * w;
    }
    let delta = 0;
    for (let i = 0; i < n; i++) delta += Math.abs(sig[i] - puntajes[i]);
    puntajes = sig;
    if (delta < 1e-6 * n) break;
  }
  return Array.from(puntajes);
}

/**
 * Maximal Marginal Relevance: elige `k` elementos equilibrando relevancia contra redundancia
 * con lo ya elegido, para no decir lo mismo tres veces. Devuelve índices en orden de elección.
 */
export function mmrSelect(puntajes, vecs, k, lambda = 0.72) {
  const n = puntajes.length;
  const max = Math.max(...puntajes) || 1;
  const rel = puntajes.map((s) => s / max);
  const elegidos = [];
  const maxSim = new Float64Array(n);
  const usado = new Uint8Array(n);
  while (elegidos.length < Math.min(k, n)) {
    let mejor = -1;
    let mejorVal = -Infinity;
    for (let i = 0; i < n; i++) {
      if (usado[i]) continue;
      const val = lambda * rel[i] - (1 - lambda) * maxSim[i];
      if (val > mejorVal) {
        mejorVal = val;
        mejor = i;
      }
    }
    if (mejor < 0) break;
    usado[mejor] = 1;
    elegidos.push(mejor);
    for (let i = 0; i < n; i++) {
      if (usado[i]) continue;
      const s = cosine(vecs.vectors[i], vecs.norms[i], vecs.vectors[mejor], vecs.norms[mejor]);
      if (s > maxSim[i]) maxSim[i] = s;
    }
  }
  return elegidos;
}
