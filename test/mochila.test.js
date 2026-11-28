import { test } from 'node:test';
import assert from 'node:assert/strict';
import { terminos, seleccionar, integrar } from '../src/mochila.js';

const mem = () => [
  { id: 1, texto: 'El usuario se llama Ana', fijado: true, archivado: false },
  { id: 2, texto: 'El usuario es alérgico al maní', fijado: true, archivado: false },
  { id: 3, texto: 'El usuario prefiere programar en JavaScript', fijado: false, archivado: false },
  { id: 4, texto: 'El usuario prefiere programar con JavaScript', fijado: false, archivado: false },
  { id: 5, texto: 'El usuario vive en Cartagena', fijado: false, archivado: false },
  { id: 6, texto: 'El usuario tiene un gato llamado Simón', fijado: false, archivado: true },
];

test('terminos quita tildes, vacías y recorta raíces', () => {
  assert.deepEqual(terminos('El usuario programa en JavaScript'), ['progra', 'javasc']);
});

test('raiz une formas del mismo verbo y género', () => {
  const r = (w) => terminos(w)[0];
  assert.equal(r('vivo'), r('vive'));
  assert.equal(r('vivo'), r('vivir'));
  assert.equal(r('gata'), r('gato'));
  assert.equal(r('trabajo'), r('trabaja'));
  assert.equal(r('jurado'), r('jurados'));
  assert.equal(r('mascota'), r('mascotas'));
  assert.notEqual(r('perro'), r('pera'));
});

test('seleccionar: fijados siempre, irrelevantes, redundantes y archivados fuera', () => {
  const r = seleccionar(mem(), '¿En qué lenguaje me gusta programar?', 1000);
  const ids = r.usados.map((m) => m.id).sort();
  assert.deepEqual(ids, [1, 2, 4]); // 3 y 4 empatan: gana el más reciente
  const razon = Object.fromEntries(r.descartados.map((d) => [d.id, d.razon]));
  assert.deepEqual(razon, { 3: 'redundante', 5: 'irrelevante', 6: 'archivado' });
});

test('seleccionar respeta el presupuesto salvo para fijados', () => {
  const r = seleccionar(mem(), 'programar JavaScript Cartagena', 0);
  assert.deepEqual(r.usados.map((m) => m.id).sort(), [1, 2]);
  assert.ok(r.descartados.some((d) => d.razon === 'presupuesto'));
});

test('integrar: agrega, reemplaza por id y no duplica', () => {
  const m = mem();
  const r = integrar(m, [
    { texto: 'El usuario vive en Bogotá', fijado: false, reemplaza: 5 },
    { texto: 'El usuario prefiere programar en JavaScript', fijado: false, reemplaza: 0 },
    { texto: 'El usuario estudia Ingeniería Multimedia', fijado: false, reemplaza: 0 },
  ]);
  assert.deepEqual(r, { agregados: 1, actualizados: 1, ignorados: 1 });
  assert.equal(m.find((x) => x.id === 5).texto, 'El usuario vive en Bogotá');
  assert.equal(m.at(-1).id, 7);
});

test('las claves rescatan recuerdos con sinónimos y no se cuentan como tokens enviados', () => {
  const m = [{ id: 1, texto: 'El usuario tiene un perro llamado Toby', claves: 'mascota animal perro', fijado: false, archivado: false }];
  const r = seleccionar(m, '¿Qué mascota tengo?', 1000);
  assert.deepEqual(r.usados.map((x) => x.id), [1]);
  assert.equal(r.tokensUsados, Math.ceil(m[0].texto.length / 4));
});

test('leerHecho interpreta el formato compacto y tolera campos que faltan', async () => {
  const { leerHecho } = await import('../src/nucleo.js');
  assert.deepEqual(leerHecho('alérgica a la penicilina|alergia medicamento salud|1|0'),
    { texto: 'alérgica a la penicilina', claves: 'alergia medicamento salud', fijado: true, reemplaza: 0, ambito: 'global' });
  assert.deepEqual(leerHecho('trabaja en Kodea | trabajo empresa | 0 | 5'),
    { texto: 'trabaja en Kodea', claves: 'trabajo empresa', fijado: false, reemplaza: 5, ambito: 'global' });
  assert.deepEqual(leerHecho('solo el hecho'), { texto: 'solo el hecho', claves: '', fijado: false, reemplaza: 0, ambito: 'global' });
});

test('leerJSON lee el perfil y tolera respuestas sin JSON', async () => {
  const { leerJSON } = await import('../src/nucleo.js');
  const r = leerJSON('{"r":"Hola","m":["vive en Bogotá|vivo ciudad|0|0"],"p":"Estudiante, prefiere respuestas cortas."}');
  assert.equal(r.perfil, 'Estudiante, prefiere respuestas cortas.');
  assert.equal(r.recuerdos[0].texto, 'vive en Bogotá');
  assert.deepEqual(leerJSON('texto suelto'), { respuesta: 'texto suelto', recuerdos: [], perfil: '' });
});
