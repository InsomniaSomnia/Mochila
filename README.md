# Agent Memory Hackathon — MOCHILA

Capa de memoria para agentes de IA que decide qué recuerdos entran al contexto y cuáles se descartan, para gastar menos tokens sin perder lo importante. Proyecto del Agent Memory Hackathon (DevFest Cartagena 2026).

## Cómo funciona (MVP de consola)
En cada turno:
1. **Selección local (0 tokens):** MOCHILA puntúa los recuerdos con BM25 contra el mensaje y llena un presupuesto de tokens. Los recuerdos **fijados** (nombre, alergias, reglas) siempre entran; el resto se descarta con su razón: `irrelevante`, `redundante`, `presupuesto` o `archivado`.
2. **Una sola llamada a Gemini** responde y, en el mismo JSON, extrae los hechos nuevos con unas **claves** de búsqueda (sinónimos). Las claves solo se usan para buscar en local; nunca se envían al modelo.
3. **Integración:** los hechos nuevos se agregan sin duplicar; si corrigen uno anterior, lo reemplazan. Ante contradicciones gana el más reciente.
4. Solo se envían los **2 últimos turnos** de conversación; lo demás vive en la memoria.
5. Si un mensaje es muy largo (más de ~250 tokens, por ejemplo un documento pegado), se comprime con el compresor de contexto antes de enviarlo: se usan las frases clave y la última frase (normalmente la pregunta) siempre se conserva. La respuesta trae `compresion: { frases, elegidas, tokensOriginal, tokensComprimido, ahorro }`.

### Perfil adaptativo
La IA deduce **quién es el usuario y cómo prefiere las respuestas** (rol, nivel técnico, estilo) a partir de lo que pide, pregunta, cómo escribe y los documentos que envía, y lo va ajustando durante la conversación. Va en la misma llamada (campo `p` del JSON, vacío si no cambia), se guarda en `data/memoria.perfil.json` y se envía al principio de cada turno. Ya no hay largos fijos: el largo, el tono y el formato dependen del perfil.

Ejemplo real: tras enviar una revisión clínica, el perfil fue *"Médico que necesita resúmenes clínicos prácticos"* y "¿Qué es la penicilina?" recibió una respuesta técnica (beta-lactámico, indicaciones). Tras "no entendí nada, explícame como si tuviera 10 años", pasó a *"Médico que prefiere explicaciones muy sencillas como para niños"* y la misma pregunta recibió "es como un soldadito que caza bacterias malas".

Coste medido con la conversación fija de 9 turnos: unos 4.750 tokens frente a ~3.700 sin perfil (+28 %), con las mismas respuestas correctas. Es el precio de adaptarse: el perfil viaja en cada turno.

### Ahorro por forma de responder (no por recortar texto)
- Si el mensaje solo aporta datos, la IA contesta con un acuse corto y no repite lo dicho; si pregunta, responde directo (máx. ~40 palabras salvo que pida detalle).
- Los hechos se extraen como líneas `hecho|claves|f|id` en vez de objetos JSON con nombres de campo repetidos, y en 3ª persona sin sujeto ("vive en Bogotá" en vez de "El usuario vive en Bogotá").
- La búsqueda local usa un stemmer ligero en español ("vivo", "vive" y "vivir" → "viv"), para no depender de que el LLM escriba todas las formas del verbo en las claves.

Medido con una conversación fija de 8 turnos (4 de datos + 4 preguntas), tokens reales de la API:

| | Antes | Después |
|---|---|---|
| Salida | 885 | 377 (−57 %) |
| Entrada | 2.722 | 2.906 (+7 %) |
| Total | 3.607 | 3.283 (−9 %) |
| Respuestas correctas | 4/4 | 4/4 |

Gemini no es determinista: los números varían algo entre ejecuciones.

`/comparar <pregunta>` ejecuta la misma pregunta sin MOCHILA (toda la memoria + todo el historial) y con MOCHILA, y muestra los **tokens reales** que devuelve la API (`usageMetadata`).

## Requisitos
- Node.js 20.6 o superior (sin dependencias externas).
- Una clave de Gemini creada en Google AI Studio.

## Uso
```bash
cp .env.example .env   # y pega tu clave en GEMINI_API_KEY
npm run web            # página básica + API en http://127.0.0.1:3000
npm run contexto       # compresor de textos largos en http://127.0.0.1:3001
npm run agente         # agente con MOCHILA en consola
npm run chat           # chat base sin memoria (envía todo el historial)
npm test               # pruebas del motor
```
Comandos dentro del agente: `/memoria`, `/fijar <id>`, `/olvidar <id>`, `/recuperar <id>`, `/comparar <texto>`, `/perfil`, `/borrar`, `/ayuda`, `salir`.
La memoria se guarda en `data/memoria.json` (configurable con `MOCHILA_ARCHIVO`); el presupuesto con `MOCHILA_PRESUPUESTO` (120 por defecto).

## API HTTP (para el frontend)
Servidor sin dependencias (`src/servidor.js`). Variables opcionales en `.env`: `PUERTO` (3000), `HOST` (`127.0.0.1`; `0.0.0.0` para la red local) y `CORS_ORIGIN` (`*`; por ejemplo `http://localhost:5173`). Todas las respuestas son JSON; los errores llegan como `{ "error": "..." }` con estado 400, 404, 413 o 502 (fallo de Gemini).

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/estado` | — | `{ modelo, presupuesto, perfil, memorias: [Recuerdo] }` |
| `POST /api/chat` | `{ "mensaje": "..." }` (máx. 20.000 caracteres) | `{ respuesta, tokens, seleccion, cambios, compresion, perfil, perfilCambio }` (`compresion` es `null` si el mensaje es corto) |
| `POST /api/comparar` | `{ "mensaje": "..." }` | `{ sinMochila: { respuesta, tokens }, conMochila: { respuesta, tokens, seleccion }, ahorroEntrada }` |
| `POST /api/memoria/:id/fijar` | — | `Recuerdo` (alterna fijado) |
| `POST /api/memoria/:id/olvidar` | — | `Recuerdo` (archivado, no se borra) |
| `POST /api/memoria/:id/recuperar` | — | `Recuerdo` |
| `DELETE /api/memoria` | — | `{ borrados }`: borra todos los recuerdos, el perfil, la conversación, `data/memoria.json` y `data/memoria.perfil.json` (no se puede deshacer) |

Tipos:
- `Recuerdo`: `{ id, texto, claves, fijado, archivado, creado }`
- `tokens` (reales, de Gemini): `{ entrada, salida, razonamiento, total }`
- `seleccion`: `{ usados: [Recuerdo + puntaje + tokens], descartados: [Recuerdo + puntaje + tokens + razon], tokensUsados, tokensTotales }`; `razon` ∈ `irrelevante`, `redundante`, `presupuesto`, `archivado`. Los tokens por recuerdo son estimados.
- `cambios`: `{ agregados, actualizados, ignorados }`

La conversación reciente vive en memoria del servidor (un solo usuario); los recuerdos persisten en `data/memoria.json`.

## Compresor de contexto (programa aparte)
`npm run contexto` (o `/contexto` dentro de `npm run web`, que es lo que corre en Render) abre una página para pegar o **añadir un archivo** largo (PDF, Word .docx, Markdown, HTML, texto, CSV o código) y quedarse solo con las frases clave dentro de un presupuesto de tokens:
1. El texto se parte en frases (`Intl.Segmenter`).
2. **Importancia global:** TextRank sobre el grafo de similitud TF-IDF entre frases (las frases con las que el resto del texto "está de acuerdo").
3. **Relevancia local:** BM25 contra la pregunta, si la hay (60 % pregunta, 40 % global).
4. **MMR** ordena sin repetir ideas y se llena el presupuesto; las frases elegidas se envían en su orden original.

Rutas: `POST /api/comprimir` `{ texto, pregunta?, presupuesto? }` (local, 0 tokens) y `POST /api/preguntar` `{ texto, pregunta, presupuesto? }` (misma pregunta a Gemini con el texto completo y el comprimido, tokens reales).

Medido con el reglamento de la hackathon (34 frases, ~645 tokens) y presupuesto de 80 tokens: 4/4 preguntas correctas con **77–82 % menos tokens de entrada**. Con el presupuesto por defecto (300) y el PDF: 52 % menos, respuesta correcta.

Los archivos se leen en el navegador. Para PDF y DOCX se cargan desde jsDelivr, solo cuando hacen falta, [pdf.js](https://github.com/mozilla/pdf.js) (Apache-2.0) y [mammoth](https://github.com/mwilson/mammoth.js) (BSD-2-Clause); necesitan internet. No se incluye OCR de imágenes ni PDF escaneados.

## Limitaciones conocidas
- La búsqueda es léxica: depende de que las claves generadas cubran cómo se preguntará.
- El stemmer es ligero y hecho a mano, no un stemmer completo.
- Los tokens por recuerdo se estiman (~4 caracteres por token); la cifra oficial es la de la API.

## Herramientas y código de terceros
- Google Gemini API (tier gratuito de AI Studio).
- [spider-crawler](https://github.com/lulu38m/spider-crawler) (MIT, © 2026 Lucas Moreau): `src/textrank.js` es un port a JavaScript de `src/summarize/textrank.ts` (TF-IDF, TextRank y MMR); la idea de quitar el plural antes de la raíz viene de su `text.ts`. Licencia en `licencias/spider-crawler-MIT.txt`.
- pdf.js (Apache-2.0) y mammoth (BSD-2-Clause), cargados desde CDN en `contexto/index.html`.
- Desarrollado con ayuda de Claude Code.
