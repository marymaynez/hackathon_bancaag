// Encargo: agente con dos dueños.
//  - Quien envía (ej. Valentina en Miami) financia y pone las reglas.
//  - Quien recibe (ej. Rosa en Rosario) pide en lenguaje natural lo que necesita.
// La plata se queda en dólares digitales generando rendimiento y solo se convierte
// y se paga, directo al comercio, en el momento exacto de la necesidad.

import { randomUUID } from 'node:crypto';
import { BeloSim } from './belo-sim.js';
import { defaultMandate, evaluate, trustProposal, applyPatch, envelopeSpent, CATEGORY_TO_ENVELOPE, ENVELOPE_LABELS } from './policy.js';
import { parseRequest, parseRules } from './interpreter.js';
import { Ledger } from './ledger.js';
import { narratePaid, narrateNeedsApproval, narrateDenied, narrateRejectedByHuman, describePatch } from './narrator.js';

// Referencia de costo de una remesa tradicional (comisión + margen de tipo de cambio).
const TRADITIONAL_COST = 0.05 + 0.04;
const get = (o, path) => path.split('.').reduce((a, k) => a?.[k], o);

export class Encargo {
  constructor({ sim, mandate, fundUSDC = 1500 } = {}) {
    this.sim = sim || new BeloSim();
    this.mandate = mandate || defaultMandate();
    this.ledger = new Ledger();
    this.messages = [];
    this.pending = new Map(); // aprobaciones de pagos
    this.proposals = new Map(); // cambios de reglas propuestos
    this.sim.createAccount({ id: this.mandate.sender.accountId, belotag: this.mandate.sender.belotag, owner: this.mandate.sender.name, country: 'US', yieldUSDC: fundUSDC });
    this.ledger.append({ type: 'mandate_created', day: this.sim.day, summary: `${this.mandate.sender.name} creó el Encargo para ${this.mandate.beneficiary.name} con US$${fundUSDC} en rendimiento.` });
  }

  get month() { return Math.floor(this.sim.day / 30); }

  #say(to, text, extra = {}) {
    const m = { id: randomUUID().slice(0, 8), to, text, day: this.sim.day, ...extra };
    this.messages.push(m);
    return m;
  }

  // ---------- pedido de la familia ----------
  async handleRequest(text, { hasAttachment = false } = {}) {
    const b = this.mandate.beneficiary;
    this.#say('agent_from_beneficiary', text, { from: b.name });
    const parsed = await parseRequest(text, this.sim.allPayees(), { hasAttachment });
    const payee = this.sim.allPayees().find((p) => p.id === parsed.payeeId) || null;

    const rateNow = this.sim.midRate() * (1 - this.sim.spread);
    let amountARS = parsed.amount;
    if (parsed.amount && parsed.currency === 'USD') amountARS = Math.round(parsed.amount * rateNow);
    const amountUSD = amountARS ? amountARS / rateNow : 0;

    const requestsToday = this.ledger.entries.filter((e) => e.type === 'request' && e.day === this.sim.day).length;
    this.ledger.append({ type: 'request', day: this.sim.day, text, parsedBy: parsed.source, payeeId: payee?.id || null, amountARS });

    const intent = { payee, amountUSD, evidence: parsed.evidence, scam: parsed.scam };
    const result = evaluate(intent, { mandate: this.mandate, ledger: this.ledger.entries, month: this.month, requestsToday });
    const base = { payee, amountARS, amountUSD, envelope: result.envelope, checks: result.checks, parsed };

    if (result.decision === 'deny') {
      const env = result.envelope && this.mandate.envelopes[result.envelope];
      const suggestionUSD = env ? Math.min(result.remainingUSD ?? 0, this.mandate.rules.maxPerTxUSD) : 0;
      const n = narrateDenied({ mandate: this.mandate, payee, amountARS, checks: result.checks, suggestionUSD, rateNow });
      this.ledger.append({ type: 'denied', day: this.sim.day, payeeId: payee?.id || null, amountARS, reasons: result.checks.filter((c) => !c.ok).map((c) => c.rule) });
      this.#say('beneficiary', n.beneficiary);
      this.#say('sender', (parsed.scam ? '⚠️ Posible estafa a ' + b.name + '. Llamala. ' : '') + n.sender, { checks: result.checks });
      return { status: 'denied', ...base, explanation: n };
    }

    if (result.decision === 'approval') {
      const id = 'apr_' + randomUUID().slice(0, 6);
      this.pending.set(id, { id, ...base, createdDay: this.sim.day });
      const n = narrateNeedsApproval({ mandate: this.mandate, payee, amountARS, amountUSD, checks: result.checks });
      this.ledger.append({ type: 'approval_requested', day: this.sim.day, approvalId: id, payeeId: payee.id, amountARS, reasons: result.checks.filter((c) => !c.ok).map((c) => c.rule) });
      this.#say('beneficiary', n.beneficiary);
      this.#say('sender', n.sender, { approvalId: id, checks: result.checks });
      return { status: 'needs_approval', approvalId: id, ...base, explanation: n };
    }

    return this.#execute({ ...base, approvedBy: 'agente (dentro de tus reglas)' });
  }

  // ---------- aprobación humana ----------
  async decide(approvalId, approve) {
    const p = this.pending.get(approvalId);
    if (!p) throw new Error('No existe esa aprobación pendiente');
    this.pending.delete(approvalId);
    if (!approve) {
      const n = narrateRejectedByHuman({ mandate: this.mandate, payee: p.payee, amountARS: p.amountARS });
      this.ledger.append({ type: 'approval_rejected', day: this.sim.day, approvalId, by: this.mandate.sender.name });
      this.mandate.trust.cleanStreak[p.envelope] = 0;
      this.#say('beneficiary', n.beneficiary);
      this.#say('sender', n.sender);
      return { status: 'rejected', explanation: n };
    }
    // Revalidar límites duros (pudo cambiar el saldo del sobre mientras esperaba).
    const re = evaluate({ payee: p.payee, amountUSD: p.amountUSD, evidence: true }, { mandate: this.mandate, ledger: this.ledger.entries, month: this.month });
    if (re.decision === 'deny') {
      const n = narrateDenied({ mandate: this.mandate, payee: p.payee, amountARS: p.amountARS, checks: re.checks, suggestionUSD: 0, rateNow: 0 });
      this.#say('sender', 'Aunque lo aprobaste, ya no entra en tus límites duros: ' + n.sender);
      this.#say('beneficiary', n.beneficiary);
      return { status: 'denied', explanation: n };
    }
    this.ledger.append({ type: 'approval_granted', day: this.sim.day, approvalId, by: this.mandate.sender.name });
    return this.#execute({ ...p, approvedBy: this.mandate.sender.name });
  }

  async #execute({ payee, amountARS, envelope, approvedBy, parsed, checks }) {
    const accountId = this.mandate.sender.accountId;
    const steps = [];
    // 1. Cotizar exactamente lo necesario (just-in-time)
    const quote = this.sim.quote_for_target({ to: 'ARS', amountOut: amountARS });
    steps.push({ tool: 'belo.get_fx_quote', out: `US$${quote.amountIn} → $${quote.amountOut} ARS @ ${quote.rate.toFixed(2)}` });
    // 2. Sacar solo esos dólares del rendimiento
    this.sim.yield_withdraw({ accountId, amount: quote.amountIn });
    steps.push({ tool: 'belo.yield_withdraw', out: `US$${quote.amountIn} salen del rendimiento` });
    // 3. Convertir
    const fx = this.sim.convert({ accountId, quoteId: quote.quoteId });
    steps.push({ tool: 'belo.convert', out: fx.txId });
    // 4. Pagar directo al comercio (o código de efectivo)
    let pay, cash = null;
    if (payee.category === 'efectivo') {
      cash = this.sim.create_cash_code({ accountId, amount: amountARS, beneficiary: this.mandate.beneficiary.name });
      pay = cash;
      steps.push({ tool: 'belo.create_cash_code', out: `código ${cash.code}` });
    } else {
      pay = this.sim.pay_merchant({ accountId, payeeId: payee.id, amount: amountARS, currency: 'ARS', reference: parsed?.note || '' });
      steps.push({ tool: 'belo.pay_merchant', out: `${pay.txId} → ${payee.name}` });
    }
    // Vuelto de redondeo vuelve a rendir
    const leftover = this.sim.get_balances({ accountId }).balances.USDC;
    if (leftover > 0) this.sim.yield_deposit({ accountId, amount: leftover });

    const savings = { feesUSD: quote.amountIn * (TRADITIONAL_COST - this.sim.spread) };
    const rec = this.ledger.append({
      type: 'payment', day: this.sim.day, month: this.month, envelope, payeeId: payee.id, payeeName: payee.name,
      amountARS, amountUSD: quote.amountIn, rate: quote.rate, approvedBy, txIds: [fx.txId, pay.txId], savingsUSD: savings.feesUSD,
      rulesChecked: checks.map((c) => c.rule),
    });
    const remainingUSD = this.mandate.envelopes[envelope].limitUSD - envelopeSpent(this.ledger.entries, envelope, this.month);
    const n = narratePaid({ mandate: this.mandate, payee, amountARS, quote, envelope, remainingUSD, savings, cash });
    this.#say('beneficiary', n.beneficiary, cash ? { cashCode: cash.code } : {});
    this.#say('sender', n.sender, { why: n.why, ledgerSeq: rec.seq, checks, steps });

    // Confianza progresiva
    if (parsed?.evidence || approvedBy !== 'agente (dentro de tus reglas)') {
      this.mandate.trust.cleanStreak[envelope] = (this.mandate.trust.cleanStreak[envelope] || 0) + 1;
    }
    const tp = trustProposal(this.mandate, envelope);
    if (tp && ![...this.proposals.values()].some((p) => p.kind === 'trust' && p.patch[0].path === tp.patch[0].path)) {
      const id = 'prp_' + randomUUID().slice(0, 6);
      this.proposals.set(id, { id, ...tp, lines: describePatch(tp.patch) });
      this.#say('sender', tp.summary, { proposalId: id });
    }
    return { status: 'paid', payee, amountARS, amountUSD: quote.amountIn, envelope, steps, ledger: rec, explanation: n };
  }

  // ---------- reglas en lenguaje natural (siempre con confirmación) ----------
  async proposeRules(text) {
    const raw = await parseRules(text, this.mandate);
    const patch = raw.map((p) => ({ ...p, from: get(this.mandate, p.path) })).filter((p) => p.from !== undefined && p.from !== p.to);
    if (!patch.length) {
      this.#say('sender', 'No encontré un cambio concreto en eso. Probá por ejemplo: "en farmacia aprobá solo hasta 60 dólares".');
      return null;
    }
    const id = 'prp_' + randomUUID().slice(0, 6);
    const prop = { id, kind: 'rules', text, patch, lines: describePatch(patch) };
    this.proposals.set(id, prop);
    this.#say('sender', `Entendí esto. ¿Lo confirmo?\n• ${prop.lines.join('\n• ')}`, { proposalId: id });
    return prop;
  }

  confirmProposal(id, accept) {
    const p = this.proposals.get(id);
    if (!p) throw new Error('Propuesta inexistente');
    this.proposals.delete(id);
    if (!accept) {
      this.#say('sender', 'Perfecto, dejé las reglas como estaban.');
      return { status: 'discarded' };
    }
    applyPatch(this.mandate, p.patch);
    if (p.kind === 'trust') this.mandate.trust.cleanStreak[p.patch[0].path.split('.')[1]] = 0;
    this.ledger.append({ type: 'rule_change', day: this.sim.day, by: this.mandate.sender.name, changes: p.lines });
    this.#say('sender', `Reglas actualizadas:\n• ${p.lines.join('\n• ')}`);
    this.#say('beneficiary', `${this.mandate.sender.name} actualizó lo que puedo pagar por vos. Ya está vigente.`);
    return { status: 'applied', mandate: this.mandate };
  }

  advanceDays(n) {
    this.sim.advanceDays(n);
    return this.snapshot();
  }

  snapshot() {
    const bal = this.sim.get_balances({ accountId: this.mandate.sender.accountId });
    const payments = this.ledger.entries.filter((e) => e.type === 'payment');
    const envelopes = Object.entries(this.mandate.envelopes).map(([k, v]) => ({
      key: k, label: ENVELOPE_LABELS[k], ...v, spentUSD: envelopeSpent(this.ledger.entries, k, this.month),
    }));
    return {
      day: this.sim.day,
      month: this.month,
      rate: this.sim.midRate(),
      mandate: this.mandate,
      envelopes,
      balances: bal,
      stats: {
        paidUSD: payments.reduce((s, e) => s + e.amountUSD, 0),
        savedUSD: payments.reduce((s, e) => s + e.savingsUSD, 0),
        yieldEarnedUSD: bal.yield.earnedUSDC,
        payments: payments.length,
      },
      messages: this.messages,
      pending: [...this.pending.values()].map((p) => ({ id: p.id, payee: p.payee.name, amountARS: p.amountARS, amountUSD: p.amountUSD, envelope: p.envelope, reasons: p.checks.filter((c) => !c.ok).map((c) => c.detail) })),
      proposals: [...this.proposals.values()],
      ledger: this.ledger.entries,
      ledgerValid: this.ledger.verify(),
      payees: this.sim.allPayees().map(({ id, name, category, verified }) => ({ id, name, category, verified, envelope: CATEGORY_TO_ENVELOPE[category] })),
    };
  }
}
