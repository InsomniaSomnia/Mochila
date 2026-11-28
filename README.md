# Agent Memory Hackathon — MOCHILA

Capa de memoria para agentes de IA que decide qué recuerdos entran al contexto y cuáles se descartan, para gastar menos tokens sin perder lo importante. Proyecto del Agent Memory Hackathon (DevFest Cartagena 2026).

## Cómo funciona (MVP de consola)
En cada turno:
1. **Selección local (0 tokens):** MOCHILA puntúa los recuerdos con BM25 contra el mensaje y llena un presupuesto de tokens. Los recuerdos **fijados** (nombre, alergias, reglas) siempre entran; el resto se descarta con su razón: `irrelevante`, `redundante`, `presupuesto` o `archivado`.
2. **Una sola llamada a Gemini** responde y, en el mismo JSON, extrae los hechos nuevos con unas **claves** de búsqueda (sinónimos). Las claves solo se usan para buscar en local; nunca se envían al modelo.
3. **Integración:** los hechos nuevos se agregan sin duplicar; si corrigen uno anterior, lo reemplazan. Ante contradicciones gana el más reciente.
4. Solo se envían los **2 últimos turnos** de conversación; lo demás vive en la memoria.

`/comparar <pregunta>` ejecuta la misma pregunta sin MOCHILA (toda la memoria + todo el historial) y con MOCHILA, y muestra los **tokens reales** que devuelve la API (`usageMetadata`).

## Requisitos
- Node.js 20.6 o superior (sin dependencias externas).
- Una clave de Gemini creada en Google AI Studio.

## Uso
```bash
cp .env.example .env   # y pega tu clave en GEMINI_API_KEY
npm run web            # página básica + API en http://127.0.0.1:3000
npm run agente         # agente con MOCHILA en consola
npm run chat           # chat base sin memoria (envía todo el historial)
npm test               # pruebas del motor
```
Comandos dentro del agente: `/memoria`, `/fijar <id>`, `/olvidar <id>`, `/recuperar <id>`, `/comparar <texto>`, `/ayuda`, `salir`.
La memoria se guarda en `data/memoria.json` (configurable con `MOCHILA_ARCHIVO`); el presupuesto con `MOCHILA_PRESUPUESTO` (120 por defecto).

## API HTTP (para el frontend)
Servidor sin dependencias (`src/servidor.js`). Variables opcionales en `.env`: `PUERTO` (3000), `HOST` (`127.0.0.1`; `0.0.0.0` para la red local) y `CORS_ORIGIN` (`*`; por ejemplo `http://localhost:5173`). Todas las respuestas son JSON; los errores llegan como `{ "error": "..." }` con estado 400, 404, 413 o 502 (fallo de Gemini).

| Método y ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/estado` | — | `{ modelo, presupuesto, memorias: [Recuerdo] }` |
| `POST /api/chat` | `{ "mensaje": "..." }` (máx. 2000 caracteres) | `{ respuesta, tokens, seleccion, cambios }` |
| `POST /api/comparar` | `{ "mensaje": "..." }` | `{ sinMochila: { respuesta, tokens }, conMochila: { respuesta, tokens, seleccion }, ahorroEntrada }` |
| `POST /api/memoria/:id/fijar` | — | `Recuerdo` (alterna fijado) |
| `POST /api/memoria/:id/olvidar` | — | `Recuerdo` (archivado, no se borra) |
| `POST /api/memoria/:id/recuperar` | — | `Recuerdo` |

Tipos:
- `Recuerdo`: `{ id, texto, claves, fijado, archivado, creado }`
- `tokens` (reales, de Gemini): `{ entrada, salida, razonamiento, total }`
- `seleccion`: `{ usados: [Recuerdo + puntaje + tokens], descartados: [Recuerdo + puntaje + tokens + razon], tokensUsados, tokensTotales }`; `razon` ∈ `irrelevante`, `redundante`, `presupuesto`, `archivado`. Los tokens por recuerdo son estimados.
- `cambios`: `{ agregados, actualizados, ignorados }`

La conversación reciente vive en memoria del servidor (un solo usuario); los recuerdos persisten en `data/memoria.json`.

## Limitaciones conocidas
- La búsqueda es léxica: depende de que las claves generadas cubran cómo se preguntará.
- La raíz de las palabras es un recorte a 5 letras, no un stemmer real.
- Los tokens por recuerdo se estiman (~4 caracteres por token); la cifra oficial es la de la API.

## Herramientas y código de terceros
- Google Gemini API (tier gratuito de AI Studio).
- Desarrollado con ayuda de Claude Code.
