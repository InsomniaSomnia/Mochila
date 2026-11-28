# MEMO — una memoria que recuerda lo importante y olvida lo que sobra

Proyecto del **Agent Memory Hackathon** (DevFest Cartagena 2026).

> Imagina contarle a un asistente que eres alérgica a la penicilina. Veinte mensajes después le pides un antibiótico… y te recomienda penicilina.
> O peor: para no olvidarlo, relee la conversación entera en cada mensaje, y cada pregunta cuesta más que la anterior.

## Recordar todo sale caro. Olvidar sale peor.
Hoy los asistentes de IA solo tienen dos caminos. O **cargan con toda la conversación** en cada mensaje, y la factura de tokens crece sin parar, o **la recortan** y pierden justo lo que importaba. Y aunque recuerden, le hablan igual a una médica que a un niño de diez años.

Las personas no funcionamos así. Una buena amiga no repasa cada conversación que han tenido antes de contestarte: **sabe qué es importante de ti, se acuerda de eso cuando hace falta y te habla como tú entiendes.** Eso es MEMO.

## Lo que pasa cuando le escribes a MEMO
Cada mensaje pasa por cinco decisiones antes de llegar a la IA, y solo una de ellas cuesta tokens.

**1. ¿Esto es un documento enorme?** Si pegas un PDF de veinte páginas y preguntas algo, MEMO no se lo manda entero a la IA. Lee el texto como lo haría un buen estudiante antes de un examen: detecta las frases que sostienen el resto del documento y las que responden a tu pregunta, y se queda solo con esas. Nunca descarta la pregunta ni lo que dices de ti ("soy médica…"). Con el reglamento de esta hackathon, la IA respondió bien gastando **hasta un 82 % menos**.

**2. ¿Qué necesito recordar para responder esto?** MEMO guarda lo que sabe de ti como notas cortas ("es vegetariana", "trabaja en Kodea", "tiene una gata llamada Luna"). En vez de entregar toda la libreta, elige solo las notas que tienen que ver con tu pregunta, sin repetidas y sin pasarse de un límite. Entiende preguntas dichas de otra forma: "¿qué mascota tengo?" encuentra a Luna aunque nunca dijiste "mascota". **Esta elección no gasta nada de IA:** MEMO la hace por su cuenta, en milisegundos.

**3. ¿Hay algo que jamás puedo olvidar?** Tu nombre, tus alergias, tu dieta y tus reglas quedan **fijados**: viajan siempre, aunque la pregunta no tenga nada que ver. Por eso, si pides "recomiéndame un almuerzo", MEMO no olvida que eres vegetariana. Lo vital no compite por espacio.

**4. ¿Cómo le gusta a esta persona que le respondan?** MEMO va formando una idea de quién eres por lo que pides, cómo escribes y lo que envías, y la ajusta mientras hablas. Envía una revisión clínica y te tratará como médica: "la penicilina es un antibiótico beta-lactámico bactericida…". Escribe "no entendí nada, explícamelo como a un niño" y cambia al instante: "la penicilina es como un soldadito que caza bacterias malas". **Nadie le dijo "soy médica": lo dedujo del documento. Y la petición de hablar como a un niño no la olvida en el siguiente mensaje: la convierte en tu forma preferida de que te expliquen.**

**5. Una sola llamada a la IA, que hace tres cosas a la vez.** Con las notas justas, MEMO hace una única consulta a Gemini que responde, apunta lo nuevo que aprendió de ti y actualiza tu perfil, todo junto. Si solo le cuentas algo, contesta "Anotado." en vez de repetirte todo: así ahorra **más de la mitad de los tokens de salida**. Y si dices "me mudé a Bogotá", la próxima vez que preguntes dónde vives responderá "Bogotá", no la ciudad de antes.

## Por qué MEMO es distinto
- **Piensa antes de gastar.** Casi todo el trabajo de memoria (elegir, descartar, resumir documentos) ocurre sin la IA. La IA se usa una sola vez por mensaje, y solo con lo necesario.
- **No trata igual todos los recuerdos.** Lo vital está protegido, lo relevante entra, lo repetido y lo que no viene al caso se queda fuera, y siempre sabemos por qué.
- **Se adapta a la persona, no solo a la pregunta.** El mismo dato se explica distinto a quien lo necesita distinto.
- **No hay que creernos: se puede ver.** Cada respuesta muestra qué notas usó, cuáles descartó y por qué, y los tokens reales que devolvió la API.

## Compruébalo tú mismo
MEMO está hecho para la validación en vivo: escribe tus propios datos, haz tus propias preguntas y pulsa **Comparar**. La misma pregunta se envía "sin MEMO" (con toda la memoria y toda la conversación) y "con MEMO", y se muestran los dos consumos reales lado a lado. En `/contexto` puedes subir tu propio PDF o documento de Word y ver qué frases sobreviven.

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

### Bajo el capó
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
