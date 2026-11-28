# MEMO — una memoria que recuerda lo importante y olvida lo que sobra

Proyecto del **Agent Memory Hackathon** (DevFest Cartagena 2026).

## El problema
Los asistentes de IA tienen dos formas de "recordar", y las dos fallan:
- **Releerlo todo en cada mensaje.** Cuanto más hablas, más caro y más lento se vuelve, porque cada pregunta arrastra toda la conversación anterior.
- **Olvidar.** Si se recorta la conversación para ahorrar, la IA pierde justo lo que importaba: tu nombre, tu alergia o lo que le pediste hace diez mensajes.

Además, todos reciben la misma respuesta: a una médica y a un niño les explica igual.

## Qué hace MEMO
MEMO es una memoria para asistentes de IA que funciona como una buena libreta de notas:

- **Escucha y apunta solo lo que vale la pena.** Mientras conversas, MEMO anota los datos que importan sobre ti ("es vegetariana", "trabaja en Kodea") en frases cortas, y trata de dejar fuera lo pasajero ("hoy llovió").
- **Antes de cada respuesta, elige qué notas llevar.** No le pasa toda la libreta a la IA: escoge solo las que tienen que ver con lo que preguntas, sin repetir y sin pasarse de un límite. Esa elección la hace MEMO por su cuenta, sin gastar nada de IA.
- **Lo vital nunca se queda fuera.** Tu nombre, tus alergias, tu dieta o tus reglas quedan **fijados**: viajan siempre, aunque la pregunta no tenga que ver. Por eso, si pides "recomiéndame un almuerzo", MEMO no olvida que eres vegetariana.
- **Se corrige sola.** Si dices "me mudé a Bogotá", MEMO da por buena la nota más reciente y responde "Bogotá", no "Cartagena". Si repites algo, no lo apunta dos veces.
- **Entiende preguntas dichas de otra forma.** "¿Qué mascota tengo?" encuentra "tiene una gata llamada Luna", aunque nunca dijiste "mascota".
- **Aprende cómo te gusta que te respondan.** MEMO va deduciendo quién eres por lo que pides, cómo escribes y los documentos que envías, y ajusta el tono, el nivel y el largo. Si cambias ("explícamelo más simple"), cambia contigo.
- **Lee documentos largos sin gastar de más.** Si pegas o subes un texto largo (PDF, Word, Markdown, código…), MEMO se queda con las frases clave antes de mandarlo a la IA, sin perder la pregunta ni lo que dices de ti.
- **Responde sin rodeos.** Si solo le das datos, contesta "Anotado." en vez de repetirte todo. Así gasta menos.

Y todo se puede **ver**: en cada respuesta MEMO muestra qué notas llevó, cuáles dejó fuera y por qué, y cuántos tokens gastó de verdad.

## Un ejemplo
1. *"Me llamo Laura, soy alérgica a la penicilina y vegetariana."* → MEMO responde "Anotado." y fija las tres notas.
2. *"Trabajo en Nubix."* … *"Ya no, ahora estoy en Kodea."* → A "¿Dónde trabajo?" responde "En Kodea".
3. *"¿Qué antibiótico debo evitar?"* → "La penicilina." Llevó solo las notas que tocaban.
4. Pega una revisión clínica → MEMO deduce "Médico que necesita resúmenes clínicos" y responde con lenguaje técnico.
5. *"No entendí nada, explícamelo como a un niño."* → Ajusta el perfil y "la penicilina es como un soldadito que caza bacterias malas".

## Resultados (medidos con la IA real, no estimados)
Los tokens salen de lo que devuelve la propia API de Gemini en cada llamada. Gemini no responde siempre igual, así que los números varían un poco entre ejecuciones.

| Qué se midió | Resultado |
|---|---|
| Misma pregunta con toda la memoria frente a la que elige MEMO (12 recuerdos) | **42–43 % menos** tokens de entrada, misma respuesta |
| Responder sin repetir lo dicho (conversación de 8 turnos) | **57 % menos** tokens de salida, 9 % menos en total, 4/4 respuestas correctas |
| Documento largo (reglamento de la hackathon, 34 frases) | **77–82 % menos** tokens de entrada, 4/4 preguntas correctas |
| Perfil adaptativo | Cuesta un **28 % más** de tokens: es el precio de responder a cada persona como necesita |

En la web, el botón **Comparar** hace la misma pregunta "sin MEMO" y "con MEMO" y muestra los dos consumos reales, para que cualquiera lo compruebe con sus propios datos.

## Cómo probarlo
Necesitas Node.js 20.6 o superior (no hay nada que instalar) y una clave gratuita de Gemini de Google AI Studio.

```bash
cp .env.example .env   # pega tu clave en GEMINI_API_KEY
npm run web            # abre http://127.0.0.1:3000
```

Otras formas de usarlo:
```bash
npm run agente         # MEMO en la terminal (escribe /ayuda)
npm run contexto       # solo el lector de documentos largos, en http://127.0.0.1:3001
npm run chat           # un chat SIN memoria, para comparar
npm test               # las pruebas automáticas
```

En la web también está el lector de documentos, en `/contexto`. Allí puedes subir un PDF o un Word y ver qué frases se quedan.

## Lo que todavía no hace
- Encuentra las notas por palabras y sinónimos, no por significado profundo. Si preguntas con palabras muy distintas, puede no encontrar una nota.
- No lee imágenes ni PDF escaneados.
- Cuando un dato cambia, la nota vieja se queda guardada (MEMO responde con la más reciente, pero no la archiva sola).
- Todavía hay una sola conversación. **Siguiente paso:** varias conversaciones, con notas *globales* (sobre ti, válidas en todas) y *locales* (solo de esa conversación), conectadas en un grafo para priorizar lo más central.

---

## Detalles técnicos

### Cómo funciona por dentro
En cada mensaje:
1. **Si el mensaje es muy largo** (más de ~250 tokens), se comprime: se parte en frases, TextRank mide qué frases son centrales en el texto, BM25 cuáles responden a la pregunta, y MMR elige sin repetir hasta llenar un presupuesto. La última frase (la pregunta) y las frases en primera persona ("me llamo…") se conservan siempre.
2. **Selección de notas, local y sin coste:** cada nota se puntúa con BM25 contra el mensaje, buscando en su texto y en sus *claves* (sinónimos que la IA escribió al guardarla y que nunca se envían). Se aplica un stemmer ligero en español ("vivo", "vive" y "vivir" → "viv"). Los fijados entran siempre; el resto se descarta como `irrelevante`, `redundante` (≥ 60 % de parecido con otra ya elegida), `presupuesto` o `archivado`. En un empate gana la más reciente.
3. **Una sola llamada a Gemini** con PERFIL + NOTAS + los 2 últimos turnos + el mensaje. Devuelve JSON `{ r, m, p }`: la respuesta, los hechos nuevos como líneas `hecho|claves|f|id`, y el perfil reescrito solo si cambió.
4. **Integración:** los hechos nuevos se agregan sin duplicar; si corrigen uno anterior (`id`), lo reemplazan.

Lo que **no** se acortó a propósito: una versión del prompt un 40 % más corta hizo que Gemini dejara de guardar el nombre y la alergia. Y la regla de qué se fija es explícita, porque cuando se hizo general dejó de fijar la dieta.

### Configuración
Variables en `.env`: `GEMINI_API_KEY` (obligatoria), `GEMINI_MODEL` (`gemini-3.5-flash-lite`), `MOCHILA_ARCHIVO` (`data/memoria.json`; el perfil va en `data/memoria.perfil.json`), `MOCHILA_PRESUPUESTO` (120 tokens de notas por turno), `PUERTO` (3000), `PUERTO_CONTEXTO` (3001), `HOST` (`127.0.0.1`; `0.0.0.0` en Render) y `CORS_ORIGIN` (`*`). Los nombres de las variables conservan el nombre interno anterior del proyecto (MOCHILA).

Comandos de la consola: `/memoria`, `/fijar <id>`, `/olvidar <id>`, `/recuperar <id>`, `/comparar <texto>`, `/perfil`, `/borrar`, `/ayuda`, `salir`.

### API HTTP (para el frontend)
Todas las respuestas son JSON; los errores llegan como `{ "error": "..." }` con estado 400, 404, 413 o 502 (fallo de Gemini).

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/estado` | — | `{ modelo, presupuesto, perfil, memorias: [Recuerdo] }` |
| `POST /api/chat` | `{ "mensaje": "..." }` (máx. 20.000 caracteres) | `{ respuesta, tokens, seleccion, cambios, compresion, perfil, perfilCambio }` (`compresion` es `null` si el mensaje es corto) |
| `POST /api/comparar` | `{ "mensaje": "..." }` | `{ sinMochila: { respuesta, tokens }, conMochila: { respuesta, tokens, seleccion, compresion }, ahorroEntrada }` |
| `POST /api/memoria/:id/fijar` | — | `Recuerdo` (alterna fijado) |
| `POST /api/memoria/:id/olvidar` | — | `Recuerdo` (archivado, no se borra) |
| `POST /api/memoria/:id/recuperar` | — | `Recuerdo` |
| `DELETE /api/memoria` | — | `{ borrados }`: borra recuerdos, perfil, conversación y sus archivos (no se puede deshacer) |
| `POST /api/comprimir` | `{ texto, pregunta?, presupuesto? }` | Frases elegidas y descartadas con sus puntajes (local, 0 tokens) |
| `POST /api/preguntar` | `{ texto, pregunta, presupuesto? }` | La misma pregunta a Gemini con el texto completo y el comprimido, con tokens reales |

Tipos:
- `Recuerdo`: `{ id, texto, claves, fijado, archivado, creado }`
- `tokens` (reales, de Gemini): `{ entrada, salida, razonamiento, total }`
- `seleccion`: `{ usados, descartados, tokensUsados, tokensTotales }`; cada descartado lleva `razon`. Los tokens por nota son estimados (~4 caracteres por token).
- `cambios`: `{ agregados, actualizados, ignorados }`
- `compresion`: `{ frases, elegidas, tokensOriginal, tokensComprimido, ahorro }`

La conversación reciente vive en la memoria del servidor (una sola conversación). Las notas y el perfil se guardan en `data/`, que no se sube al repositorio.

### Archivos
- `src/nucleo.js`: el corazón: prompt, perfil, compresión de mensajes y cada turno.
- `src/mochila.js`: elegir, descartar e integrar notas (BM25, stemmer, redundancia).
- `src/compresor.js` y `src/textrank.js`: lector de textos largos (TextRank, TF-IDF, MMR).
- `src/gemini.js`: llamada a la API, con reintentos ante errores 429 y 503.
- `src/servidor.js` + `public/index.html`: web y API. `src/agente.js`: consola. `contexto/`: el lector de documentos como programa aparte.
- `test/`: 13 pruebas automáticas del motor (no llaman a la IA).

## Herramientas y código de terceros
- Google Gemini API (tier gratuito de AI Studio).
- [spider-crawler](https://github.com/lulu38m/spider-crawler) (MIT, © 2026 Lucas Moreau): `src/textrank.js` es un port a JavaScript de `src/summarize/textrank.ts` (TF-IDF, TextRank y MMR); la idea de quitar el plural antes de la raíz viene de su `text.ts`. Licencia en `licencias/spider-crawler-MIT.txt`.
- [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0) y [mammoth](https://github.com/mwilson/mammoth.js) (BSD-2-Clause), cargados desde jsDelivr en `contexto/index.html` solo al subir un PDF o un DOCX (necesitan internet).
- Desarrollado con ayuda de Claude Code.
