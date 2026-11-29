// Motor de reglas del "Mandato". 100% determinístico: el modelo de lenguaje NUNCA
// decide si se mueve plata. Interpreta pedidos y redacta; esta función decide.

export const CATEGORY_TO_ENVELOPE = {
  electricidad: 'servicios', gas: 'servicios', agua: 'servicios', internet: 'servicios',
  farmacia: 'salud', clinica: 'salud',
  educacion: 'educacion',
  supermercado: 'comida',
  efectivo: 'libre',
};

export const ENVELOPE_LABELS = {
  servicios: 'Servicios de la casa', salud: 'Salud', educacion: 'Educación', comida: 'Comida', libre: 'Libre / efectivo',
};

export function defaultMandate() {
  return {
    sender: { name: 'Valentina', belotag: 'valen.mia', city: 'Miami', accountId: 'acc_valentina' },
    beneficiary: { name: 'Rosa', relation: 'mamá', belotag: 'rosa.ros', city: 'Rosario', currency: 'ARS', accountId: 'acc_encargo_rosa' },
    monthlyBudgetUSD: 400,
    envelopes: {
      servicios: { limitUSD: 120, autoApproveUSD: 60 },
      salud: { limitUSD: 150, autoApproveUSD: 40 },
      educacion: { limitUSD: 80, autoApproveUSD: 0 },
      comida: { limitUSD: 100, autoApproveUSD: 30 },
      libre: { limitUSD: 50, autoApproveUSD: 20 },
    },
    rules: {
      maxPerTxUSD: 200,
      onlyVerifiedPayees: true,
      requireEvidenceAboveUSD: 25, // sin factura/recibo por encima de esto => pide aprobación
      maxRequestsPerDay: 4,
    },
    trust: { cleanStreak: {} }, // operaciones limpias seguidas por sobre
  };
}

// Calcula el estado de gasto del mes para un sobre.
export function envelopeSpent(ledgerEntries, envelope, month) {
  return ledgerEntries
    .filter((e) => e.type === 'payment' && e.envelope === envelope && e.month === month)
    .reduce((s, e) => s + e.amountUSD, 0);
}

/**
 * @param intent  { kind, payee, amountUSD, evidence }
 * @param ctx     { mandate, ledger, month, requestsToday }
 * @returns       { decision: 'auto'|'approval'|'deny', envelope, checks: [{rule, ok, level, detail}] }
 */
export function evaluate(intent, ctx) {
  const { mandate, ledger = [], month = 0, requestsToday = 0 } = ctx;
  const checks = [];
  const add = (rule, ok, level, detail) => checks.push({ rule, ok, level, detail });

  if (intent.scam) {
    add('alerta_estafa', false, 'deny', 'El pedido tiene señales de una estafa conocida (alguien que dice ser del banco, premios o urgencias). No muevo plata y te aviso.');
    return { decision: 'deny', envelope: null, checks };
  }
  if (!intent.payee) {
    add('comercio_identificado', false, 'deny', 'No pude identificar a quién hay que pagar.');
    return { decision: 'deny', envelope: null, checks };
  }
  if (!(intent.amountUSD > 0)) {
    add('monto_valido', false, 'deny', 'No encontré un monto válido en el pedido.');
    return { decision: 'deny', envelope: null, checks };
  }

  const envelope = CATEGORY_TO_ENVELOPE[intent.payee.category];
  const env = envelope && mandate.envelopes[envelope];
  if (!env) {
    add('sobre_permitido', false, 'deny', `La categoría "${intent.payee.category}" no tiene un sobre habilitado.`);
    return { decision: 'deny', envelope: null, checks };
  }
  add('sobre_permitido', true, 'info', `Corresponde al sobre "${ENVELOPE_LABELS[envelope]}".`);

  // Verificación del comercio
  if (mandate.rules.onlyVerifiedPayees && !intent.payee.verified) {
    add('comercio_verificado', false, 'approval', `${intent.payee.name} no es un comercio verificado: necesita tu OK.`);
  } else {
    add('comercio_verificado', true, 'info', `${intent.payee.name} es un comercio verificado.`);
  }

  // Tope por operación
  if (intent.amountUSD > mandate.rules.maxPerTxUSD) {
    add('tope_por_operacion', false, 'deny', `Supera el máximo por operación (US$${mandate.rules.maxPerTxUSD}).`);
  } else {
    add('tope_por_operacion', true, 'info', `Dentro del máximo por operación (US$${mandate.rules.maxPerTxUSD}).`);
  }

  // Presupuesto del sobre
  const spent = envelopeSpent(ledger, envelope, month);
  const remaining = env.limitUSD - spent;
  if (intent.amountUSD > remaining + 1e-9) {
    add('presupuesto_sobre', false, 'deny', `En "${ENVELOPE_LABELS[envelope]}" quedan US$${remaining.toFixed(2)} este mes y el pedido es de US$${intent.amountUSD.toFixed(2)}.`);
  } else {
    add('presupuesto_sobre', true, 'info', `Quedan US$${remaining.toFixed(2)} de US$${env.limitUSD} en el sobre.`);
  }

  // Presupuesto mensual total
  const spentTotal = ledger.filter((e) => e.type === 'payment' && e.month === month).reduce((s, e) => s + e.amountUSD, 0);
  if (spentTotal + intent.amountUSD > mandate.monthlyBudgetUSD + 1e-9) {
    add('presupuesto_mensual', false, 'deny', `Se pasaría del presupuesto mensual (US$${mandate.monthlyBudgetUSD}).`);
  } else {
    add('presupuesto_mensual', true, 'info', `Presupuesto mensual: US$${(spentTotal + intent.amountUSD).toFixed(2)} de US$${mandate.monthlyBudgetUSD}.`);
  }

  // Velocidad (anti-abuso / anti-estafa a la persona mayor)
  if (requestsToday >= mandate.rules.maxRequestsPerDay) {
    add('pedidos_por_dia', false, 'approval', `Ya hubo ${requestsToday} pedidos hoy: inusual, lo reviso contigo.`);
  }

  // Evidencia
  if (!intent.evidence && intent.amountUSD > mandate.rules.requireEvidenceAboveUSD && intent.payee.category !== 'efectivo') {
    add('evidencia', false, 'approval', `No hay factura o recibo y supera US$${mandate.rules.requireEvidenceAboveUSD}.`);
  } else if (intent.evidence) {
    add('evidencia', true, 'info', 'Hay factura/recibo que coincide con el pedido.');
  }

  // Anomalía: monto muy por encima del histórico de ese comercio
  const prev = ledger.filter((e) => e.type === 'payment' && e.payeeId === intent.payee.id).map((e) => e.amountUSD);
  if (prev.length >= 1) {
    const avg = prev.reduce((a, b) => a + b, 0) / prev.length;
    if (intent.amountUSD > avg * 2.5) {
      add('monto_inusual', false, 'approval', `Es ${(intent.amountUSD / avg).toFixed(1)}x lo habitual en ${intent.payee.name} (promedio US$${avg.toFixed(2)}).`);
    }
  }

  // Umbral de aprobación automática del sobre
  if (intent.amountUSD > env.autoApproveUSD) {
    add('umbral_autoaprobacion', false, 'approval', `Supera lo que me dejaste aprobar solo en este sobre (US$${env.autoApproveUSD}).`);
  } else {
    add('umbral_autoaprobacion', true, 'info', `Está dentro de lo que puedo aprobar solo (hasta US$${env.autoApproveUSD}).`);
  }

  const failed = checks.filter((c) => !c.ok);
  const decision = failed.some((c) => c.level === 'deny') ? 'deny' : failed.some((c) => c.level === 'approval') ? 'approval' : 'auto';
  return { decision, envelope, remainingUSD: remaining, checks };
}

// Confianza progresiva: tras N operaciones limpias en un sobre, el agente PROPONE
// subir el umbral de autoaprobación. Nunca lo sube solo.
export function trustProposal(mandate, envelope, streakNeeded = 3) {
  const streak = mandate.trust.cleanStreak[envelope] || 0;
  const env = mandate.envelopes[envelope];
  if (!env || streak < streakNeeded) return null;
  const next = Math.min(env.limitUSD, Math.ceil((Math.max(env.autoApproveUSD, 10) * 1.5) / 5) * 5);
  if (next <= env.autoApproveUSD) return null;
  return {
    kind: 'trust',
    patch: [{ path: `envelopes.${envelope}.autoApproveUSD`, from: env.autoApproveUSD, to: next }],
    summary: `${streak} pedidos seguidos en "${ENVELOPE_LABELS[envelope]}" fueron legítimos y con comprobante. ¿Me dejas aprobar solo hasta US$${next} (antes US$${env.autoApproveUSD})?`,
  };
}

// Aplica un parche [{path, to}] al mandato, validando rutas y valores.
export function applyPatch(mandate, patch) {
  const allowed = /^(monthlyBudgetUSD|rules\.(maxPerTxUSD|requireEvidenceAboveUSD|maxRequestsPerDay|onlyVerifiedPayees)|envelopes\.(servicios|salud|educacion|comida|libre)\.(limitUSD|autoApproveUSD))$/;
  for (const p of patch) {
    if (!allowed.test(p.path)) throw new Error('Regla no editable: ' + p.path);
    const keys = p.path.split('.');
    let o = mandate;
    for (const k of keys.slice(0, -1)) o = o[k];
    const last = keys.at(-1);
    if (typeof o[last] === 'number' && !(typeof p.to === 'number' && p.to >= 0)) throw new Error('Valor inválido para ' + p.path);
    o[last] = p.to;
  }
  // Coherencia: autoaprobación nunca mayor al límite del sobre
  for (const env of Object.values(mandate.envelopes)) env.autoApproveUSD = Math.min(env.autoApproveUSD, env.limitUSD);
  return mandate;
}
