// Pruebas del grafo global/local, ámbitos por chat, promoción, TextRank, vecindad y limpieza.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seleccionar, integrar, estimarTokens, terminos, similitud } from '../src/mochila.js';

// Garantiza que importar nucleo.js nunca toque data/ aunque alguien corra node --test sin variable de entorno.
process.env.MOCHILA_ARCHIVO ||= '/tmp/mochila-test-grafo.json';

test('recuerdo local de chat A no entra en chat B (razon: otro chat) y sí entra en chat A', () => {
  const memorias = [
    {
      id: 1,
      texto: 'El contrato revisado en este chat vence en diciembre',
      claves: 'contrato vencimiento diciembre',
      fijado: false,
      archivado: false,
      ambito: 'local',
      chat: 'chat-a',
    },
    {
      id: 2,
      texto: 'Regla temporal del chat A: responder en tabla',
      claves: 'regla tabla formato',
      fijado: true,
      archivado: false,
      ambito: 'local',
      chat: 'chat-a',
    },
    {
      id: 3,
      texto: 'La minuta del viernes menciona costos de nube',
      claves: 'minuta viernes nube',
      fijado: false,
      archivado: false,
      ambito: 'local',
      chat: 'chat-a',
    },
    {
      id: 4,
      texto: 'Borrador antiguo del contrato laboral',
      claves: 'contrato borrador',
      fijado: false,
      archivado: true,
      ambito: 'local',
      chat: 'chat-a',
    },
  ];

  // En chat B: ningún local de chat A entra; los activos se descartan con 'otro chat' y el archivado con 'archivado'.
  const enB = seleccionar(memorias, '¿Cuándo vence el contrato revisado?', 1000, 'chat-b');
  assert.deepEqual(enB.usados, []);
  const porIdB = Object.fromEntries(enB.descartados.map((d) => [d.id, d]));
  assert.equal(porIdB[1].razon, 'otro chat');
  assert.equal(porIdB[2].razon, 'otro chat');
  assert.equal(porIdB[3].razon, 'otro chat');
  assert.equal(porIdB[4].razon, 'archivado');
  for (const id of [1, 2, 3]) {
    assert.equal(porIdB[id].ambito, 'local');
    assert.equal(porIdB[id].local, 0);
    assert.equal(porIdB[id].global, 0);
    assert.equal(porIdB[id].vecindad, 0);
    assert.equal(porIdB[id].puntaje, 0);
  }

  // En chat A: el relevante y el fijado entran; el irrelevante queda con local === 0 (sin bono +0.2).
  const enA = seleccionar(memorias, '¿Cuándo vence el contrato revisado?', 1000, 'chat-a');
  assert.deepEqual(enA.usados.map((m) => m.id).sort((a, b) => a - b), [1, 2]);
  const usado1 = enA.usados.find((m) => m.id === 1);
  assert.equal(usado1.ambito, 'local');
  assert.ok(usado1.local > 1, 'un local relevante en su chat recibe bono +0.2 sobre BM25 normalizado');
  assert.equal(usado1.global, 0);
  const desc3 = enA.descartados.find((d) => d.id === 3);
  assert.equal(desc3.razon, 'irrelevante');
  assert.equal(desc3.local, 0);
  assert.equal(desc3.global, 0);
  assert.equal(desc3.vecindad, 0);
});

test('recuerdo global (explícito o heredado sin campo ambito) aparece en chats A y B cuando es relevante', () => {
  const memorias = [
    {
      id: 1,
      texto: 'El usuario trabaja como arquitecto de software en Medellín',
      claves: 'trabajo arquitecto software medellin',
      fijado: false,
      archivado: false,
      ambito: 'global',
      chat: 'chat-a',
    },
    {
      // Recuerdo heredado sin campo ambito: debe asumirse 'global'.
      id: 2,
      texto: 'El usuario prefiere programar servicios en TypeScript',
      claves: 'programar servicios typescript lenguaje',
      fijado: false,
      archivado: false,
    },
  ];

  const enA = seleccionar(memorias, 'arquitecto de software y TypeScript', 1000, 'chat-a');
  const enB = seleccionar(memorias, 'arquitecto de software y TypeScript', 1000, 'chat-b');

  assert.deepEqual(enA.usados.map((m) => m.id).sort((a, b) => a - b), [1, 2]);
  assert.deepEqual(enB.usados.map((m) => m.id).sort((a, b) => a - b), [1, 2]);
  for (const m of [...enA.usados, ...enB.usados]) {
    assert.equal(m.ambito, 'global');
  }
});

test('promoción local → global: hecho parecido en otro chat (similitud >= 0.6) promueve a global', () => {
  const memorias = [];
  const t1 = 'Prepara reporte financiero mensual del equipo';
  const t2 = 'Revisa reporte financiero mensual del equipo';
  assert.ok(similitud(terminos(t1), terminos(t2)) >= 0.6, 'los textos de prueba deben superar similitud 0.6');

  const r1 = integrar(
    memorias,
    [{ texto: t1, claves: 'reporte financiero equipo', fijado: false, reemplaza: 0, ambito: 'local' }],
    'chat-a'
  );
  assert.deepEqual(r1, { agregados: 1, actualizados: 0, ignorados: 0 });
  assert.equal(memorias.length, 1);
  assert.equal(memorias[0].ambito, 'local');
  assert.equal(memorias[0].chat, 'chat-a');

  const r2 = integrar(
    memorias,
    [{ texto: t2, claves: 'reporte financiero equipo', fijado: false, reemplaza: 0, ambito: 'local' }],
    'chat-b'
  );
  assert.deepEqual(r2, { agregados: 0, actualizados: 1, ignorados: 0 });
  assert.equal(memorias.length, 1);
  assert.equal(memorias[0].ambito, 'global');
  assert.equal(memorias[0].texto, t2);

  // Tras promocionarse, ya es visible en un tercer chat.
  const enC = seleccionar(memorias, 'reporte financiero del equipo', 500, 'chat-c');
  assert.deepEqual(enC.usados.map((m) => m.id), [1]);
  assert.equal(enC.usados[0].ambito, 'global');
});

test('promoción local → global: texto idéntico en otro chat promueve, pero en el mismo chat sigue local', () => {
  // Caso 1: texto idéntico repetido en otro chat → promueve y cuenta como actualizado (no ignorado).
  const memOtroChat = [];
  const hecho = 'Evalúa migración de base de datos PostgreSQL';
  assert.deepEqual(
    integrar(memOtroChat, [{ texto: hecho, claves: 'migracion postgresql', fijado: false, reemplaza: 0, ambito: 'local' }], 'chat-a'),
    { agregados: 1, actualizados: 0, ignorados: 0 }
  );
  assert.equal(memOtroChat[0].ambito, 'local');

  assert.deepEqual(
    integrar(memOtroChat, [{ texto: hecho, claves: 'migracion postgresql', fijado: false, reemplaza: 0, ambito: 'local' }], 'chat-b'),
    { agregados: 0, actualizados: 1, ignorados: 0 }
  );
  assert.equal(memOtroChat.length, 1);
  assert.equal(memOtroChat[0].ambito, 'global');

  // Ya siendo global, repetir el mismo texto sin promoción sí se ignora.
  assert.deepEqual(
    integrar(memOtroChat, [{ texto: hecho, claves: 'migracion postgresql', fijado: false, reemplaza: 0, ambito: 'local' }], 'chat-c'),
    { agregados: 0, actualizados: 0, ignorados: 1 }
  );

  // Caso 2: en el mismo chat NO se promueve a global (ni idéntico ni parecido).
  const memMismoChat = [];
  const a = 'Analiza contrato de arrendamiento comercial vigente';
  const b = 'Revisa contrato de arrendamiento comercial vigente';
  assert.ok(similitud(terminos(a), terminos(b)) >= 0.6);

  assert.deepEqual(
    integrar(memMismoChat, [{ texto: a, claves: 'contrato arrendamiento', fijado: false, reemplaza: 0, ambito: 'local' }], 'chat-a'),
    { agregados: 1, actualizados: 0, ignorados: 0 }
  );
  assert.deepEqual(
    integrar(memMismoChat, [{ texto: a, claves: 'contrato arrendamiento', fijado: false, reemplaza: 0, ambito: 'local' }], 'chat-a'),
    { agregados: 0, actualizados: 0, ignorados: 1 }
  );
  assert.equal(memMismoChat[0].ambito, 'local');

  assert.deepEqual(
    integrar(memMismoChat, [{ texto: b, claves: 'contrato arrendamiento', fijado: false, reemplaza: 0, ambito: 'local' }], 'chat-a'),
    { agregados: 0, actualizados: 1, ignorados: 0 }
  );
  assert.equal(memMismoChat.length, 1);
  assert.equal(memMismoChat[0].ambito, 'local');

  // Caso 3: si el hecho nuevo llega como 'global' en el mismo chat, sí promueve el recuerdo existente.
  assert.deepEqual(
    integrar(memMismoChat, [{ texto: b, claves: 'contrato arrendamiento', fijado: false, reemplaza: 0, ambito: 'global' }], 'chat-a'),
    { agregados: 0, actualizados: 1, ignorados: 0 }
  );
  assert.equal(memMismoChat[0].ambito, 'global');
});

test('TextRank: con presupuesto para 1 recuerdo e igual BM25, gana el más conectado aunque tenga id menor', () => {
  // Ambos candidatos tienen exactamente 5 términos tras normalizar y el mismo largo en tokens,
  // y ambos contienen "python" una sola vez → BM25 idéntico.
  // El id 1 está fuertemente conectado al clúster de salud (ids 2..5); el id 99 está aislado pero tiene id mayor.
  const conectado = {
    id: 1,
    texto: 'Python en clinicas hospitales medicina sanitaria',
    claves: '',
    fijado: false,
    archivado: false,
    ambito: 'global',
  };
  const aislado = {
    id: 99,
    texto: 'Python en galaxias planetas cometas astronomicos',
    claves: '',
    fijado: false,
    archivado: false,
    ambito: 'global',
  };
  const memorias = [
    conectado,
    { id: 2, texto: 'Clinicas hospitales mejoran medicina sanitaria diaria', claves: '', fijado: false, archivado: false, ambito: 'global' },
    { id: 3, texto: 'Turnos medicina sanitaria para clinicas hospitales', claves: '', fijado: false, archivado: false, ambito: 'global' },
    { id: 4, texto: 'Equipo medicina sanitaria atiende clinicas hospitales', claves: '', fijado: false, archivado: false, ambito: 'global' },
    { id: 5, texto: 'Datos clinicas hospitales apoyan medicina sanitaria', claves: '', fijado: false, archivado: false, ambito: 'global' },
    aislado,
  ];

  assert.equal(terminos(conectado.texto).length, terminos(aislado.texto).length);
  const presupuesto = estimarTokens(conectado.texto);
  assert.equal(presupuesto, estimarTokens(aislado.texto));

  const r = seleccionar(memorias, 'python', presupuesto, 'principal');
  assert.deepEqual(r.usados.map((m) => m.id), [1]);

  const ganador = r.usados[0];
  const perdedor = r.descartados.find((d) => d.id === 99);
  assert.equal(perdedor.razon, 'presupuesto');
  assert.equal(ganador.local, perdedor.local, 'ambos deben empatar en relevancia BM25');
  assert.ok(ganador.global > perdedor.global, 'el nodo conectado debe tener mayor puntaje TextRank');
  assert.ok(ganador.puntaje > perdedor.puntaje, 'el puntaje final del nodo conectado debe superar al aislado');
});

test('leerHecho acepta 4 y 5 campos (|g, |l, espacios y valores faltantes) y leerJSON conserva ambito', async () => {
  const { leerHecho, leerJSON } = await import('../src/nucleo.js');

  assert.deepEqual(leerHecho('vive en Medellín|ciudad domicilio vivo|0|0'), {
    texto: 'vive en Medellín',
    claves: 'ciudad domicilio vivo',
    fijado: false,
    reemplaza: 0,
    ambito: 'global',
  });
  assert.deepEqual(leerHecho('es vegetariana|dieta comida salud|1|0|g'), {
    texto: 'es vegetariana',
    claves: 'dieta comida salud',
    fijado: true,
    reemplaza: 0,
    ambito: 'global',
  });
  assert.deepEqual(leerHecho('revisa contrato laboral hoy|documento contrato tarea|0|0|l'), {
    texto: 'revisa contrato laboral hoy',
    claves: 'documento contrato tarea',
    fijado: false,
    reemplaza: 0,
    ambito: 'local',
  });
  assert.deepEqual(leerHecho('  tarea temporal  |  tarea actual  | 0 | 3 |  L  '), {
    texto: 'tarea temporal',
    claves: 'tarea actual',
    fijado: false,
    reemplaza: 3,
    ambito: 'local',
  });
  assert.deepEqual(leerHecho('dato permanente | dato | 1 | 2 |  G  '), {
    texto: 'dato permanente',
    claves: 'dato',
    fijado: true,
    reemplaza: 2,
    ambito: 'global',
  });
  // Un valor desconocido o vacío en el 5º campo cae al valor por defecto 'global'.
  assert.equal(leerHecho('dato cualquiera|clave|0|0|otro').ambito, 'global');
  assert.equal(leerHecho('dato cualquiera|clave|0|0|').ambito, 'global');

  const json = leerJSON('{"r":"Listo.","m":["revisa factura|factura|0|0|l","es vegano|dieta|1|0|g"],"p":""}');
  assert.equal(json.recuerdos.length, 2);
  assert.equal(json.recuerdos[0].ambito, 'local');
  assert.equal(json.recuerdos[1].ambito, 'global');
});

test('puentes por vecindad entran con vecindad > 0 aunque su BM25 sea 0', () => {
  const memorias = [
    {
      id: 1,
      texto: 'Trabaja en Kodea desarrollando software clinico hospitalario',
      claves: 'kodea software clinico hospital',
      fijado: false,
      archivado: false,
      ambito: 'global',
    },
    {
      // No menciona "Kodea" (BM25 = 0), no es redundante (Jaccard < 0.6), pero comparte fuerte vecindad TF-IDF (>= 0.3).
      id: 2,
      texto: 'Administra historias medicas en software clinico hospitalario moderno',
      claves: 'software clinico hospital moderno',
      fijado: false,
      archivado: false,
      ambito: 'global',
    },
    {
      id: 3,
      texto: 'Practica natacion olimpica todas las mananas',
      claves: 'natacion deporte agua',
      fijado: false,
      archivado: false,
      ambito: 'global',
    },
    {
      id: 4,
      texto: 'Colecciona vinilos antiguos de salsa cubana',
      claves: 'musica vinilo salsa',
      fijado: false,
      archivado: false,
      ambito: 'global',
    },
  ];

  assert.ok(similitud(terminos(memorias[0].texto), terminos(memorias[1].texto)) < 0.6);

  const r = seleccionar(memorias, 'Kodea', 1000, 'principal');
  const idsUsados = r.usados.map((m) => m.id).sort((a, b) => a - b);
  assert.deepEqual(idsUsados, [1, 2]);

  const directo = r.usados.find((m) => m.id === 1);
  const puente = r.usados.find((m) => m.id === 2);
  assert.ok(directo.local > 0);
  assert.equal(puente.local, 0, 'el puente no debe coincidir por BM25 directo');
  assert.ok(puente.vecindad > 0, 'el puente debe activarse por vecindad >= 0.3 con el nodo relevante');
  assert.ok(puente.puntaje > 0);

  for (const id of [3, 4]) {
    const d = r.descartados.find((x) => x.id === id);
    assert.equal(d.razon, 'irrelevante');
    assert.equal(d.local, 0);
    assert.equal(d.vecindad, 0);
  }
});

test('seleccionar incluye desglose { local, global, vecindad, puntaje, ambito } válido en usados y descartados', () => {
  const memorias = [
    { id: 1, texto: 'El usuario se llama Mateo', claves: 'nombre', fijado: true, archivado: false, ambito: 'global' },
    { id: 2, texto: 'Prefiere programar servidores en Rust', claves: 'rust programar', fijado: false, archivado: false, ambito: 'global' },
    { id: 3, texto: 'Prefiere programar servidores con Rust', claves: 'rust programar', fijado: false, archivado: false, ambito: 'global' },
    { id: 4, texto: 'Revisa errores de compilación en Rust hoy', claves: 'rust compilacion', fijado: false, archivado: false, ambito: 'local', chat: 'chat-a' },
    { id: 5, texto: 'Estudia arquitectura en Rust para el semestre', claves: 'rust arquitectura', fijado: false, archivado: false, ambito: 'global' },
    { id: 6, texto: 'Le gusta cocinar arepas de choclo', claves: 'cocina comida', fijado: false, archivado: false, ambito: 'global' },
    { id: 7, texto: 'Documento de facturación de otro chat', claves: 'rust factura', fijado: false, archivado: false, ambito: 'local', chat: 'chat-b' },
    { id: 8, texto: 'Nota vieja archivada sobre Rust', claves: 'rust archivo', fijado: false, archivado: true, ambito: 'global' },
  ];

  // Presupuesto justo para fijado (id 1) + 2 recuerdos relevantes, forzando también un descarte por presupuesto.
  const presupuesto = estimarTokens(memorias[0].texto) + estimarTokens(memorias[3].texto) + estimarTokens(memorias[2].texto);
  const r = seleccionar(memorias, 'programar servidores compilación Rust', presupuesto, 'chat-a');

  const razones = new Set(r.descartados.map((d) => d.razon));
  assert.ok(razones.has('archivado'));
  assert.ok(razones.has('otro chat'));
  assert.ok(razones.has('irrelevante'));
  assert.ok(razones.has('redundante'));
  assert.ok(razones.has('presupuesto'));

  const todos = [...r.usados, ...r.descartados];
  assert.equal(todos.length, memorias.length);
  for (const m of todos) {
    assert.ok(m.ambito === 'global' || m.ambito === 'local', `ambito inválido en id=${m.id}`);
    assert.equal(typeof m.tokens, 'number');
    assert.ok(m.tokens > 0);
    for (const campo of ['local', 'global', 'vecindad', 'puntaje']) {
      assert.equal(typeof m[campo], 'number', `falta campo numérico ${campo} en id=${m.id}`);
      assert.ok(Number.isFinite(m[campo]) && m[campo] >= 0, `${campo} fuera de rango en id=${m.id}`);
    }
    assert.equal('_t' in m, false, 'no deben filtrarse campos temporales (_t)');
    assert.equal('_puntaje' in m, false, 'no deben filtrarse campos temporales (_puntaje)');
    assert.equal('_relevante' in m, false, 'no deben filtrarse campos temporales (_relevante)');
    const esperado = +(0.6 * m.local + 0.25 * m.global + 0.15 * m.vecindad).toFixed(3);
    assert.ok(Math.abs(m.puntaje - esperado) <= 0.002, `puntaje inconsistente en id=${m.id}: ${m.puntaje} vs ${esperado}`);
  }

  // Casos de borde: memoria vacía y consulta vacía no deben producir NaN.
  const vacia = seleccionar([], 'consulta cualquiera', 100, 'chat-a');
  assert.deepEqual(vacia, { usados: [], descartados: [], tokensUsados: 0, tokensTotales: 0 });
  const sinConsulta = seleccionar(memorias, '', 1000, 'chat-a');
  assert.deepEqual(sinConsulta.usados.map((m) => m.id), [1]); // solo entra el fijado
  for (const m of [...sinConsulta.usados, ...sinConsulta.descartados]) {
    for (const campo of ['local', 'global', 'vecindad', 'puntaje']) {
      assert.ok(Number.isFinite(m[campo]), `${campo} no es finito con consulta vacía`);
    }
  }
});

test('borrarTodo() limpia memorias, perfil y todos los chats dejando solo principal', async () => {
  const { CHAT_DEFECTO, conversar, listarChats, borrarTodo, memorias, perfilActual } = await import('../src/nucleo.js');

  const clavePrevia = process.env.GEMINI_API_KEY;
  const fetchPrevio = globalThis.fetch;
  process.env.GEMINI_API_KEY = 'clave-prueba-unitaria';
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  r: 'Entendido.',
                  m: ['revisa presupuesto del proyecto|presupuesto|0|0|l'],
                  p: 'Ingeniero que prefiere respuestas breves.',
                }),
              },
            ],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 10, thoughtsTokenCount: 0, totalTokenCount: 30 },
    }),
  });

  try {
    borrarTodo();
    assert.equal(CHAT_DEFECTO, 'principal');

    const r1 = await conversar('Hola en principal', CHAT_DEFECTO);
    const r2 = await conversar('Analizando documento en chat A', 'chat-a');
    const r3 = await conversar('Seguimiento en chat B', 'chat-b');

    assert.equal(r1.chatId, 'principal');
    assert.equal(r2.chatId, 'chat-a');
    assert.equal(r3.chatId, 'chat-b');
    assert.ok(memorias.length > 0);
    assert.notEqual(perfilActual(), '');

    const antes = listarChats();
    const idsAntes = antes.map((c) => c.id).sort();
    assert.deepEqual(idsAntes, ['chat-a', 'chat-b', 'principal']);
    for (const c of antes) assert.equal(c.mensajes, 2);

    const borrado = borrarTodo();
    assert.ok(borrado.borrados >= 1);
    assert.equal(memorias.length, 0);
    assert.equal(perfilActual(), '');
    assert.deepEqual(listarChats(), [{ id: 'principal', mensajes: 0 }]);
  } finally {
    globalThis.fetch = fetchPrevio;
    if (clavePrevia === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = clavePrevia;
    borrarTodo();
  }
});
