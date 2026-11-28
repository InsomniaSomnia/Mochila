# Agent Memory Hackathon — MOCHILA

Capa de memoria para agentes de IA que decide qué recuerdos entran al contexto y cuáles se descartan, para gastar menos tokens sin perder lo importante. Proyecto del Agent Memory Hackathon (DevFest Cartagena 2026).

## Cómo funciona (MVP de consola)
En cada turno:
1. **Selección local (0 tokens):** MOCHILA puntúa los recuerdos visibles del chat activo combinando BM25, centralidad TextRank en el grafo global y propagación por vecindad TF-IDF dentro de un presupuesto de tokens. Los recuerdos **fijados** (nombre, alergias, reglas) siempre entran; el resto se descarta con su razón: `irrelevante`, `redundante`, `presupuesto`, `archivado` u `otro chat`.
2. **Una sola llamada a Gemini** responde y, en el mismo JSON, extrae los hechos nuevos con sus **claves** de búsqueda (sinónimos) y su **ámbito** (`g` global o `l` local). Las claves solo se usan para buscar en local; nunca se envían al modelo.
3. **Integración:** los hechos nuevos se agregan sin duplicar; si corrigen uno anterior, lo reemplazan. Si un hecho `local` reaparece en otro chat, se promueve automáticamente a `global`. Ante contradicciones gana el más reciente.
4. Solo se envían los **2 últimos turnos** de conversación del chat activo; lo demás vive en la memoria.
5. Si un mensaje es muy largo (más de ~250 tokens, por ejemplo un documento pegado), se comprime con el compresor de contexto antes de enviarlo: se usan las frases clave y la última frase (normalmente la pregunta) siempre se conserva. La respuesta trae `compresion: { frases, elegidas, tokensOriginal, tokensComprimido, ahorro }`.

### Perfil adaptativo
La IA deduce **quién es el usuario y cómo prefiere las respuestas** (rol, nivel técnico, estilo) a partir de lo que pide, pregunta, cómo escribe y los documentos que envía, y lo va ajustando durante la conversación. Va en la misma llamada (campo `p` del JSON, vacío si no cambia), se guarda en `data/memoria.perfil.json` y se envía al principio de cada turno. Ya no hay largos fijos: el largo, el tono y el formato dependen del perfil.

Ejemplo real: tras enviar una revisión clínica, el perfil fue *"Médico que necesita resúmenes clínicos prácticos"* y "¿Qué es la penicilina?" recibió una respuesta técnica (beta-lactámico, indicaciones). Tras "no entendí nada, explícame como si tuviera 10 años", pasó a *"Médico que prefiere explicaciones muy sencillas como para niños"* y la misma pregunta recibió "es como un soldadito que caza bacterias malas".

Coste medido con la conversación fija de 9 turnos: unos 4.750 tokens frente a ~3.700 sin perfil (+28 %), con las mismas respuestas correctas. Es el precio de adaptarse: el perfil viaja en cada turno.

### Ahorro por forma de responder (no por recortar texto)
- Si el mensaje solo aporta datos, la IA contesta con un acuse corto y no repite lo dicho; si pregunta, responde directo (máx. ~40 palabras salvo que pida detalle).
- Los hechos se extraen como líneas `hecho|claves|f|id|a` (añadiendo ámbito `g`/`l` sobre el formato compacto original `hecho|claves|f|id`) en vez de objetos JSON con nombres de campo repetidos, y en 3ª persona sin sujeto ("vive en Bogotá" en vez de "El usuario vive en Bogotá").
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

## Grafo de memoria global/local
MOCHILA soporta múltiples conversaciones (`chatId`) separando lo que es propio de la persona de lo que solo pertenece al chat actual, sin llamadas extra al modelo:

- **Ámbitos y visibilidad:** cada hecho se extrae como `hecho|claves|f|id|a`, donde `a` es `g` (**`global`**: datos duraderos de la persona válidos en cualquier chat —nombre, salud, trabajo, ciudad, gustos—) o `l` (**`local`**: contexto que solo aplica al chat actual —documento pegado, tarea puntual, estados pasajeros—). Los recuerdos heredados sin campo `ambito` se tratan como `global`. En un chat solo son visibles los recuerdos `global` y los `local` de ese mismo `chatId`; los `local` de otros chats se descartan con `razon: 'otro chat'`.
- **Promoción `local` → `global`:** al integrar hechos nuevos, si un recuerdo `local` existente coincide (por `reemplaza` o similitud Jaccard ≥ 0,6, incluso con texto idéntico) con un hecho proveniente de **otro chat** o marcado como `global`, se promueve a `ambito: 'global'` y pasa a ser visible en todos los chats. Si se repite como `local` dentro del mismo chat, permanece `local`.
- **Puntuación sobre el grafo (reutilizando `tfidfVectors`, `cosine` y `textRank` de `src/textrank.js`):** sobre los recuerdos visibles (`!archivado` y visibles para `chatId`) se construyen vectores TF-IDF con `texto + claves` y se calculan tres señales:
  - **`local`**: relevancia BM25 frente a la consulta normalizada a `0..1`. Si el recuerdo es `local` del chat actual y tiene BM25 > 0, suma un bono de `+0.2` para priorizar el contexto del chat activo (un recuerdo local con BM25 = 0 permanece en `0`).
  - **`global`**: centralidad `textRank` sobre el grafo TF-IDF de los recuerdos globales visibles, normalizada a `0..1` (los recuerdos `local` tienen `global = 0`).
  - **`vecindad`**: para cada par de nodos visibles conectados con similitud coseno `w ≥ 0.3`, si el vecino tiene BM25 > 0 aporta `w · bm25Norm[vecino]` (sumado y acotado a `1`). Esto permite rescatar recuerdos puente relevantes aunque su BM25 directo sea `0`.
- **Fórmula de puntaje:**

  `puntaje = 0.6·local + 0.25·global + 0.15·vecindad`

  Los recuerdos fijados entran siempre; los no fijados se ordenan por puntaje exacto (y luego por `id` descendente) y se descartan si `local <= 0 && vecindad <= 0` (`irrelevante`), si tienen similitud Jaccard ≥ 0,6 con alguno ya elegido (`redundante`) o si superan el presupuesto (`presupuesto`).

### Resultados reales medidos con Gemini (`gemini-3.5-flash-lite`)
Prueba real extremo a extremo contra la API de Gemini (`POST /api/chat`, `GET /api/chats`, `GET /api/estado?chatId=...` y `POST /api/comparar`, tokens reales de `usageMetadata`):

1. **En `chat-a`** se envió: *"Me llamo Lucía. Documento del proyecto Orión: el servidor de despliegue usa el puerto 8443 y la base de datos se llama aurora_db. ¿Qué puerto usa Orión?"*
   - Respuesta: *"Usa el puerto 8443."* (`entrada: 482`, `salida: 129`, `total: 611`).
   - Memorias extraídas automáticamente (3): `[1] se llama Lucía` (**`global`**), `[2] el servidor de despliegue del proyecto Orión usa el puerto 8443` (**`local · chat-a`**) y `[3] la base de datos del proyecto Orión se llama aurora_db` (**`local · chat-a`**).
2. **En `chat-b`** se preguntó: *"¿Cómo me llamo y qué puerto usa el proyecto Orión?"*
   - Respuesta: *"Te llamas Lucía. No tengo registrada información sobre el puerto que usa el proyecto Orión."* (`entrada: 454`, `salida: 40`, `total: 494`).
   - Selección en `chat-b`: entró `[1] se llama Lucía` (`global`, `puntaje: 0.85`, `L: 1`, `G: 1`, `V: 0`, `4` tokens estimados) y se descartaron `[2]` y `[3]` con `razon: 'otro chat'` (`4` de `34` tokens estimados de memoria).
3. **Comparación sin MOCHILA vs con MOCHILA (`POST /api/comparar`, tokens reales de la API):**

| Chat y consulta | Modo | Entrada | Salida | Total | Ahorro entrada | Comportamiento observado |
|---|---|---:|---:|---:|---:|---|
| `chat-b`: nombre + puerto Orión | Sin MOCHILA | 528 | 29 | 557 | — | Filtra el dato local de `chat-a` (*"puerto 8443"*) |
| `chat-b`: nombre + puerto Orión | Con MOCHILA | 489 | 40 | 529 | **7 %** (−39 tok) | Recuerda *"Lucía"* (`global`) y aísla Orión (`otro chat`) |
| `chat-a`: nombre + BD Orión | Sin MOCHILA | 552 | 39 | 591 | — | Responde *"Lucía"* y *"aurora_db"* |
| `chat-a`: nombre + BD Orión | Con MOCHILA | 552 | 54 | 606 | 0 % | Usa los 3 recuerdos relevantes priorizando los locales de `chat-a` (`puntaje 0.72` y `0.402` vs `0.353`) |

Con solo 3 recuerdos en memoria, el aislamiento en `chat-b` ya redujo **7 %** los tokens reales de entrada (−39 tokens; solo 4 de 34 tokens estimados de memoria) y evitó filtrar datos locales de otro chat; el ahorro crece conforme se acumulan recuerdos locales en otras conversaciones. Gemini no es determinista: las cifras varían algo entre ejecuciones.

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
Comandos dentro del agente: `/memoria`, `/chat nuevo [nombre]`, `/chat <id>`, `/chats`, `/fijar <id>`, `/olvidar <id>`, `/recuperar <id>`, `/comparar <texto>`, `/perfil`, `/borrar`, `/ayuda`, `salir`.
La memoria se guarda en `data/memoria.json` (configurable con `MOCHILA_ARCHIVO`); el presupuesto con `MOCHILA_PRESUPUESTO` (120 por defecto).

## API HTTP (para el frontend)
Servidor sin dependencias (`src/servidor.js`). Variables opcionales en `.env`: `PUERTO` (3000), `HOST` (`127.0.0.1`; `0.0.0.0` para la red local) y `CORS_ORIGIN` (`*`; por ejemplo `http://localhost:5173`). Todas las respuestas son JSON; los errores llegan como `{ "error": "..." }` con estado 400, 404, 413 o 502 (fallo de Gemini). El campo `chatId` es opcional en todas las rutas que lo aceptan (por defecto `'principal'`, string no vacío de hasta 64 caracteres).

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/chats` | — | `[{ id, mensajes }]` (chats activos en memoria y cantidad de mensajes en su historial) |
| `GET /api/estado?chatId=...` | — | `{ modelo, presupuesto, perfil, chatId, memorias: [Recuerdo] }` (`chatId` opcional) |
| `POST /api/chat` | `{ "mensaje": "...", "chatId?": "principal" }` (máx. 20.000 caracteres) | `{ respuesta, tokens, seleccion, cambios, compresion, perfil, perfilCambio, chatId }` (`compresion` es `null` si el mensaje es corto) |
| `POST /api/comparar` | `{ "mensaje": "...", "chatId?": "principal" }` | `{ sinMochila: { respuesta, tokens }, conMochila: { respuesta, tokens, seleccion, compresion }, ahorroEntrada, chatId }` |
| `POST /api/memoria/:id/fijar` | — | `Recuerdo` (alterna fijado) |
| `POST /api/memoria/:id/olvidar` | — | `Recuerdo` (archivado, no se borra) |
| `POST /api/memoria/:id/recuperar` | — | `Recuerdo` |
| `DELETE /api/memoria` | — | `{ borrados }`: borra todos los recuerdos, el perfil, todos los historiales de chat (deja solo `principal`), `data/memoria.json` y `data/memoria.perfil.json` (no se puede deshacer) |

Tipos:
- `Recuerdo`: `{ id, texto, claves, fijado, archivado, ambito, chat, creado }` (`ambito` ∈ `'global'`, `'local'`; si falta en recuerdos antiguos se asume `'global'`).
- `tokens` (reales, de Gemini): `{ entrada, salida, razonamiento, total }`
- `seleccion`: `{ usados: [Recuerdo + ambito + local + global + vecindad + puntaje + tokens], descartados: [Recuerdo + ambito + local + global + vecindad + puntaje + tokens + razon], tokensUsados, tokensTotales }`; `razon` ∈ `irrelevante`, `redundante`, `presupuesto`, `archivado`, `otro chat`. Los puntajes (`local`, `global`, `vecindad`, `puntaje`) se redondean a 3 decimales y los tokens por recuerdo son estimados.
- `cambios`: `{ agregados, actualizados, ignorados }`

Las conversaciones recientes por `chatId` viven en memoria del servidor (un solo usuario, múltiples chats); los recuerdos persisten en `data/memoria.json`.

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
