// Explicaciones en lenguaje simple. Las cifras salen SIEMPRE de los datos de la
// operación (nunca de un modelo generativo), para que lo que se explica sea exacto.
import { ENVELOPE_LABELS } from './policy.js';

const ars = (n) => '$' + Math.round(n).toLocaleString('es-AR');
const usd = (n) => 'US$' + n.toFixed(2);

export function narratePaid({ mandate, payee, amountARS, quote, envelope, remainingUSD, savings, cash }) {
  const b = mandate.beneficiary, s = mandate.sender;
  const what = cash
    ? `te generé un código de retiro en efectivo por ${ars(amountARS)}: ${cash.code} (vale ${cash.validDays} días).`
    : `pagué ${ars(amountARS)} directo a ${payee.name}.`;
  return {
    beneficiary: `Listo, ${b.name}: ${what} No tuviste que hacer nada más. ${s.name} ya está al tanto.`,
    sender:
      `Pagué ${payee.name} para ${b.name} (${b.relation}): ${ars(amountARS)} = ${usd(quote.amountIn)} que salieron de tus dólares en rendimiento, ` +
      `convertidos hoy a ${quote.rate.toFixed(2)} ARS/US$. Sobre "${ENVELOPE_LABELS[envelope]}": quedan ${usd(remainingUSD)} este mes. ` +
      `Frente a una remesa tradicional te ahorraste ~${usd(savings.feesUSD)} en comisiones y tipo de cambio.`,
    why: 'Cumplía todas tus reglas: comercio verificado, dentro del presupuesto del sobre y por debajo de lo que me dejaste aprobar solo.',
  };
}

export function narrateNeedsApproval({ mandate, payee, amountARS, amountUSD, checks }) {
  const reasons = checks.filter((c) => !c.ok).map((c) => c.detail);
  return {
    beneficiary: `Recibí tu pedido de ${ars(amountARS)} para ${payee.name}. Como es un monto más grande, se lo paso a ${mandate.sender.name} para que lo apruebe. Te aviso apenas responda.`,
    sender: `${mandate.beneficiary.name} pide ${ars(amountARS)} (≈${usd(amountUSD)}) para ${payee.name}. Necesito tu OK porque: ${reasons.join(' ')}`,
  };
}

export function narrateDenied({ mandate, payee, amountARS, checks, suggestionUSD, rateNow }) {
  const reasons = checks.filter((c) => !c.ok && c.level === 'deny').map((c) => c.detail);
  if (checks.some((c) => c.rule === 'alerta_estafa')) {
    return {
      beneficiary: `${mandate.beneficiary.name}, no voy a mandar esa plata. Los bancos nunca piden transferencias ni códigos por teléfono. No le pases datos a nadie: ya le avisé a ${mandate.sender.name} para que te llame.`,
      sender: `Bloqueé un pedido de ${mandate.beneficiary.name}${amountARS ? ` por ${ars(amountARS)}` : ''} con señales de estafa telefónica ("me llamó del banco", premios, urgencias). No se movió plata.`,
    };
  }
  const sug = suggestionUSD > 1 ? ` Si te sirve, puedo hacerlo por hasta ${ars(suggestionUSD * rateNow)} ahora.` : '';
  return {
    beneficiary: `No puedo hacer ese pago${payee ? ` a ${payee.name}` : ''}${amountARS ? ` por ${ars(amountARS)}` : ''}: ${reasons.join(' ')}${sug} Si es urgente, ${mandate.sender.name} puede cambiar el límite.`,
    sender: `Rechacé un pedido de ${mandate.beneficiary.name}${payee ? ` para ${payee.name}` : ''}${amountARS ? ` por ${ars(amountARS)}` : ''}. Motivo: ${reasons.join(' ')} No se movió plata.`,
  };
}

export function narrateRejectedByHuman({ mandate, payee, amountARS }) {
  return {
    beneficiary: `${mandate.sender.name} no aprobó el pago de ${ars(amountARS)} a ${payee.name}. Pueden hablarlo entre ustedes; no se movió plata.`,
    sender: `Entendido, no pagué ${payee.name}. No se movió plata.`,
  };
}

export function describePatch(patch) {
  const label = (path) => {
    const [a, b, c] = path.split('.');
    if (a === 'monthlyBudgetUSD') return 'Presupuesto mensual total';
    if (a === 'rules') return { maxPerTxUSD: 'Máximo por operación', requireEvidenceAboveUSD: 'Pedir comprobante desde', maxRequestsPerDay: 'Pedidos por día' }[b] || b;
    return `${ENVELOPE_LABELS[b]} · ${c === 'limitUSD' ? 'tope mensual' : 'aprobación automática hasta'}`;
  };
  return patch.map((p) => `${label(p.path)}: ${p.from ?? '—'} → ${p.to}`);
}
