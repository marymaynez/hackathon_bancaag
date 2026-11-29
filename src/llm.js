// Capa opcional de lenguaje natural con Claude. Si no hay ANTHROPIC_API_KEY o el SDK
// no está instalado, devuelve null y el agente usa el intérprete determinístico.
// Importante: la salida del modelo se trata como dato NO confiable; todo pasa luego
// por validación y por el motor de reglas.

const MODEL = process.env.ENCARGO_MODEL || 'claude-opus-5-5';
let clientPromise = null;

async function getClient() {
  if (process.env.ENCARGO_OFFLINE === '1' || !process.env.ANTHROPIC_API_KEY) return null;
  if (!clientPromise) {
    clientPromise = import('@anthropic-ai/sdk')
      .then(({ default: Anthropic }) => new Anthropic())
      .catch(() => null);
  }
  return clientPromise;
}

export async function llmAvailable() {
  return Boolean(await getClient());
}

export async function structured({ system, user, schema }) {
  const client = await getClient();
  if (!client) return null;
  try {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 2000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema } },
    });
    if (res.stop_reason === 'refusal' || res.stop_reason === 'max_tokens') return null;
    const text = res.content.find((b) => b.type === 'text')?.text;
    return text ? JSON.parse(text) : null;
  } catch (err) {
    console.warn('[encargo] Claude no disponible, uso intérprete local:', err?.message || err);
    return null;
  }
}
