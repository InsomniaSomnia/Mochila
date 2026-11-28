import { test } from 'node:test';
import assert from 'node:assert/strict';
import { frases, comprimir } from '../src/compresor.js';
import { textRank, tfidfVectors } from '../src/textrank.js';

const TEXTO = [
  'La empresa Kodea fue fundada en Bogotá en 2019.',
  'Kodea desarrolla software de salud para hospitales de Colombia.',
  'El clima de Bogotá es frío y lluvioso casi todo el año.',
  'El producto principal de Kodea es un sistema de historias clínicas.',
  'Los hospitales usan el sistema de Kodea para gestionar historias clínicas y citas.',
  'La oficina tiene una máquina de café nueva.',
].join(' ');

test('frases separa el texto en oraciones', () => {
  assert.equal(frases(TEXTO).length, 6);
});

test('textRank premia las frases conectadas con el resto', () => {
  const lista = frases(TEXTO);
  const pr = textRank(tfidfVectors(lista.map((f) => f.toLowerCase().split(/\W+/))));
  const cafe = pr[5];
  assert.ok(pr[4] > cafe, 'la frase de hospitales/historias debe pesar más que la del café');
});

test('comprimir respeta el presupuesto, conserva el orden y prioriza la pregunta', () => {
  const r = comprimir(TEXTO, '¿Qué producto vende Kodea a los hospitales?', 40);
  assert.ok(r.tokensComprimido <= 40);
  assert.ok(r.tokensComprimido < r.tokensOriginal);
  const idx = r.frases.filter((f) => f.elegida).map((f) => f.i);
  assert.deepEqual(idx, [...idx].sort((a, b) => a - b), 'orden original');
  assert.ok(r.frases[3].elegida || r.frases[4].elegida, 'debe incluir la frase del producto');
  assert.equal(r.frases[5].elegida, false, 'el café no aporta');
});

test('comprimir con presupuesto amplio devuelve todo', () => {
  const r = comprimir(TEXTO, '', 10_000);
  assert.equal(r.frases.every((f) => f.elegida), true);
  assert.equal(r.ahorro, 0);
});

test('compactarMensaje deja intactos los mensajes cortos y comprime los largos conservando la pregunta', async () => {
  const { compactarMensaje } = await import('../src/nucleo.js');
  assert.deepEqual(compactarMensaje('Hola, ¿cómo estás?'), { texto: 'Hola, ¿cómo estás?', compresion: null });
  const largo = `${TEXTO} `.repeat(6) + '¿Qué producto vende Kodea?';
  const r = compactarMensaje(largo);
  assert.ok(r.compresion.tokensComprimido < r.compresion.tokensOriginal);
  assert.ok(r.texto.endsWith('¿Qué producto vende Kodea?'));
  const conDato = compactarMensaje('Me llamo Laura. ' + largo);
  assert.ok(conDato.texto.startsWith('Me llamo Laura.'), 'los datos del usuario no se comprimen');
});
