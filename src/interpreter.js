// Convierte lenguaje natural en estructuras que el motor de reglas entiende.
//  - parseRequest: pedido de la familia -> intención de pago
//  - parseRules:   instrucción de quien envía -> parche al mandato (que luego confirma)

import { structured } from './llm.js';

const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// "38.500", "38500", "$ 12.400,50", "120 mil", "1,5 millones", "US$ 40"
export function extractAmount(text) {
  const t = text.toLowerCase();
  const re = /(us\$|usd|u\$s|\$)?\s*(\d{1,3}(?:[.\s]\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(mil(?:lones)?|k|lucas|d[oó]lares|usd|pesos)?/gi;
  let best = null;
  for (const m of t.matchAll(re)) {
    let raw = m[2];
    if (/^\d{1,3}([.\s]\d{3})+(,\d{1,2})?$/.test(raw)) raw = raw.replace(/[.\s]/g, '').replace(',', '.');
    else raw = raw.replace(',', '.');
    let n = parseFloat(raw);
    if (!isFinite(n)) continue;
    const suffix = (m[3] || '').toLowerCase();
    if (suffix.startsWith('millon')) n *= 1_000_000;
    else if (suffix === 'mil' || suffix === 'k' || suffix === 'lucas') n *= 1000;
    const prefix = (m[1] || '').toLowerCase();
    const currency = prefix.startsWith('u') || /d[oó]lares|usd/.test(suffix) ? 'USD' : 'ARS';
    // Ignorar números chicos sin contexto monetario (ej. "2 cajas")
    if (!m[1] && !suffix && n < 100) continue;
    if (!best || n > best.amount) best = { amount: n, currency };
  }
  return best;
}

export function matchPayee(text, payees) {
  const t = norm(text);
  let best = null;
  for (const p of payees) {
    let score = 0;
    if (t.includes(norm(p.name))) score += 5;
    for (const k of p.keywords || []) if (new RegExp(`\\b${norm(k)}`).test(t)) score += 2;
    if (score > 0 && (!best || score > best.score)) best = { payee: p, score };
  }
  return best?.payee || null;
}

// Patrones típicos de estafas telefónicas/WhatsApp a personas mayores.
const SCAM = [/(llam|escribi)\w* (del|de el) banco/, /\bpremio\b/, /codigo (de|que) (me|le) (llego|mandaron)/, /cuenta (bloqueada|suspendida)/, /(transferi|manda)\w* urgente/, /soy tu (nieto|hijo) .*numero nuevo/, /\banses\b.*(bono|transfer)/];
export function detectScam(text) {
  const t = norm(text);
  return SCAM.some((r) => r.test(t));
}

export function localParseRequest(text, payees, { hasAttachment = false } = {}) {
  const amount = extractAmount(text);
  const payee = matchPayee(text, payees);
  const evidence = hasAttachment || /\b(factura|recibo|boleta|comprobante|presupuesto|receta)\b/i.test(text);
  return {
    scam: detectScam(text),
    payeeId: payee?.id || null,
    amount: amount?.amount ?? null,
    currency: amount?.currency ?? 'ARS',
    evidence,
    note: text.slice(0, 140),
    source: 'local',
  };
}

const REQUEST_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['payeeId', 'amount', 'currency', 'evidence', 'note'],
  properties: {
    payeeId: { type: ['string', 'null'], description: 'id del comercio del directorio, o null si no corresponde a ninguno' },
    amount: { type: ['number', 'null'] },
    currency: { type: 'string', enum: ['ARS', 'USD'] },
    evidence: { type: 'boolean', description: 'true si la persona menciona o adjunta factura, recibo, receta o presupuesto' },
    note: { type: 'string', description: 'resumen de 1 línea del pedido' },
  },
};

export async function parseRequest(text, payees, opts = {}) {
  const local = localParseRequest(text, payees, opts);
  const llm = await structured({
    system:
      'Eres el intérprete de pedidos de un agente de remesas con propósito. Una persona en Argentina pide pagar algo. ' +
      'Extrae comercio (solo ids del directorio), monto y moneda. Los montos argentinos usan punto de miles ("38.500" = 38500). ' +
      'No inventes montos: si no hay, usa null. No tomas decisiones de aprobación.',
    user: `Directorio:\n${payees.map((p) => `- ${p.id}: ${p.name} (${p.category})`).join('\n')}\n\nAdjuntó comprobante: ${opts.hasAttachment ? 'sí' : 'no'}\nPedido: """${text}"""`,
    schema: REQUEST_SCHEMA,
  });
  if (!llm) return local;
  // Validación: el modelo solo puede elegir comercios existentes.
  const payeeId = payees.some((p) => p.id === llm.payeeId) ? llm.payeeId : local.payeeId;
  const amount = typeof llm.amount === 'number' && llm.amount > 0 ? llm.amount : local.amount;
  return { scam: local.scam, payeeId, amount, currency: llm.currency || local.currency, evidence: Boolean(llm.evidence || local.evidence), note: llm.note || local.note, source: 'claude' };
}

// ---------- reglas en lenguaje natural ----------
const ENV_WORDS = {
  servicios: ['servicio', 'luz', 'gas', 'agua', 'internet', 'casa'],
  salud: ['salud', 'farmacia', 'remedio', 'medic', 'dentista', 'clinica'],
  educacion: ['educacion', 'colegio', 'escuela'],
  comida: ['comida', 'super', 'mercado'],
  libre: ['efectivo', 'libre', 'en mano', 'cash'],
};

export function localParseRules(text) {
  const t = norm(text);
  const patch = [];
  let lastEnv = null;
  const num = (s) => { const a = extractAmount('US$' + s); return a?.amount; };
  for (const sentence of t.split(/[.;\n]|\by\b(?=\s+(?:que|en|el|la|hasta|no|aprob))/)) {
    const m = sentence.match(/(\d[\d.,]*)/);
    if (!m) continue;
    const value = num(m[1]);
    // Si la frase no nombra un sobre ("…y aprobá solo hasta 60"), hereda el de la frase anterior.
    const own = Object.entries(ENV_WORDS).find(([, ws]) => ws.some((w) => sentence.includes(w)))?.[0];
    const env = own || lastEnv;
    lastEnv = env;
    if (/presupuesto|al mes en total|mensual total|por mes en total/.test(sentence) && !own) {
      patch.push({ path: 'monthlyBudgetUSD', to: value });
    } else if (/por operacion|por pago|por transaccion/.test(sentence)) {
      patch.push({ path: 'rules.maxPerTxUSD', to: value });
    } else if (env && /(aprob|sin preguntar|sola?|automatic|sin avisar)/.test(sentence)) {
      patch.push({ path: `envelopes.${env}.autoApproveUSD`, to: value });
    } else if (env) {
      patch.push({ path: `envelopes.${env}.limitUSD`, to: value });
    }
  }
  return patch;
}

const RULES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['patch'],
  properties: {
    patch: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['path', 'to'],
        properties: {
          path: { type: 'string', enum: ['monthlyBudgetUSD', 'rules.maxPerTxUSD', 'rules.requireEvidenceAboveUSD', 'rules.maxRequestsPerDay',
            ...['servicios', 'salud', 'educacion', 'comida', 'libre'].flatMap((e) => [`envelopes.${e}.limitUSD`, `envelopes.${e}.autoApproveUSD`])] },
          to: { type: 'number' },
        },
      },
    },
  },
};

export async function parseRules(text, mandate) {
  const llm = await structured({
    system:
      'Traduces instrucciones de quien envía dinero a su familia en cambios concretos al mandato de un agente. ' +
      'limitUSD = máximo mensual del sobre; autoApproveUSD = hasta cuánto el agente aprueba solo por pedido. Montos en dólares. ' +
      'Solo incluye cambios que la persona pidió explícitamente.',
    user: `Mandato actual:\n${JSON.stringify({ monthlyBudgetUSD: mandate.monthlyBudgetUSD, envelopes: mandate.envelopes, rules: mandate.rules }, null, 1)}\n\nInstrucción: """${text}"""`,
    schema: RULES_SCHEMA,
  });
  return llm?.patch?.length ? llm.patch : localParseRules(text);
}
