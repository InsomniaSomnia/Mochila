// Cliente mínimo de la API REST de Gemini (AI Studio), con fetch nativo y sin SDK.
const URL_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const ESPERAS_MS = [1000, 2000, 4000]; // backoff ante 429/503, como recomienda la doc

/**
 * Envía el historial a Gemini y devuelve el texto y los tokens reales.
 * @param {Array<{role: 'user'|'model', parts: {text: string}[]}>} contents
 * @param {{sistema?: string, esquema?: object}} [opciones] instrucción de sistema y JSON Schema de salida
 */
export async function llamarGemini(contents, { sistema, esquema } = {}) {
  const cuerpo = { contents };
  if (sistema) cuerpo.systemInstruction = { parts: [{ text: sistema }] };
  if (esquema) cuerpo.generationConfig = { responseMimeType: 'application/json', responseJsonSchema: esquema };

  const clave = process.env.GEMINI_API_KEY;
  const modelo = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  if (!clave) throw new Error('Falta GEMINI_API_KEY en el archivo .env');

  for (let intento = 0; ; intento++) {
    const res = await fetch(`${URL_BASE}/${modelo}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': clave },
      body: JSON.stringify(cuerpo),
    });

    if ((res.status === 429 || res.status === 503) && intento < ESPERAS_MS.length) {
      await new Promise((r) => setTimeout(r, ESPERAS_MS[intento]));
      continue;
    }

    const datos = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`Gemini ${res.status}: ${datos.error?.message || res.statusText}`);
    }

    const texto = datos.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
    const u = datos.usageMetadata ?? {};
    return {
      texto,
      tokens: {
        entrada: u.promptTokenCount ?? 0,
        salida: u.candidatesTokenCount ?? 0,
        razonamiento: u.thoughtsTokenCount ?? 0,
        total: u.totalTokenCount ?? 0,
      },
    };
  }
}
