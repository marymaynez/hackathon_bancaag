// Simulador de productos tipo Belo: cuentas multi-moneda, dólares digitales (USDC)
// con rendimiento, cotizaciones FX, pagos a comercios/servicios y retiro en efectivo.
// Todos los datos son ficticios. La interfaz imita lo que expondría el MCP / API de
// Belo para que el adaptador se pueda cambiar por el real sin tocar el agente.

import { randomUUID } from 'node:crypto';

const round2 = (n) => Math.round(n * 100) / 100;

// Directorio de comercios verificados (ficticios) donde el agente puede pagar directo.
export const PAYEES = [
  { id: 'energia-litoral', name: 'Energía Litoral', category: 'electricidad', country: 'AR', verified: true, keywords: ['luz', 'energia', 'energía', 'electricidad', 'electrica', 'eléctrica'] },
  { id: 'gas-ribera', name: 'Gas Ribera', category: 'gas', country: 'AR', verified: true, keywords: ['gas', 'garrafa'] },
  { id: 'aguas-parana', name: 'Aguas del Paraná', category: 'agua', country: 'AR', verified: true, keywords: ['agua'] },
  { id: 'netrio', name: 'NetRío Internet', category: 'internet', country: 'AR', verified: true, keywords: ['internet', 'wifi', 'fibra'] },
  { id: 'farmacia-san-roque', name: 'Farmacia San Roque', category: 'farmacia', country: 'AR', verified: true, keywords: ['farmacia', 'remedio', 'remedios', 'medicamento', 'medicamentos', 'pastillas', 'insulina'] },
  { id: 'clinica-sonrisas', name: 'Clínica Dental Sonrisas', category: 'clinica', country: 'AR', verified: true, keywords: ['dentista', 'dental', 'muela', 'odontólogo', 'odontologo'] },
  { id: 'centro-medico-sur', name: 'Centro Médico Sur', category: 'clinica', country: 'AR', verified: true, keywords: ['médico', 'medico', 'doctor', 'consulta', 'análisis', 'analisis', 'clínica', 'clinica'] },
  { id: 'instituto-del-sol', name: 'Instituto del Sol', category: 'educacion', country: 'AR', verified: true, keywords: ['colegio', 'escuela', 'cuota', 'matrícula', 'matricula', 'útiles', 'utiles'] },
  { id: 'super-del-barrio', name: 'Súper del Barrio', category: 'supermercado', country: 'AR', verified: true, keywords: ['super', 'súper', 'supermercado', 'mercado', 'comida'] },
  { id: 'cash-out', name: 'Retiro en efectivo (red de cobro)', category: 'efectivo', country: 'AR', verified: true, keywords: ['efectivo', 'en mano', 'retirar', 'cash'] },
];

export class BeloSim {
  constructor({ startDay = 0, arsPerUsd = 1185, dailyDevaluation = 0.0012, usdcApy = 0.05, spread = 0.006 } = {}) {
    this.day = startDay;
    this.baseRate = arsPerUsd; // ARS por 1 USD en el día 0
    this.dailyDevaluation = dailyDevaluation;
    this.usdcApy = usdcApy;
    this.spread = spread;
    this.quotes = new Map();
    this.accounts = new Map();
    this.extraPayees = [];
  }

  // ---- utilidades del simulador (no forman parte de la "API") ----
  createAccount({ id, belotag, owner, country, balances = {}, yieldUSDC = 0 }) {
    this.accounts.set(id, { id, belotag, owner, country, balances: { USDC: 0, ARS: 0, ...balances }, yieldVault: { USDC: yieldUSDC, earned: 0 } });
    return this.accounts.get(id);
  }

  advanceDays(n) {
    for (let i = 0; i < n; i++) {
      this.day += 1;
      for (const acc of this.accounts.values()) {
        const interest = acc.yieldVault.USDC * (this.usdcApy / 365);
        acc.yieldVault.USDC += interest;
        acc.yieldVault.earned += interest;
      }
    }
    return this.day;
  }

  midRate(day = this.day) {
    return this.baseRate * Math.pow(1 + this.dailyDevaluation, day);
  }

  allPayees() {
    return [...PAYEES, ...this.extraPayees];
  }

  // ---- "herramientas" estilo MCP de Belo ----
  get_balances({ accountId }) {
    const acc = this.#acc(accountId);
    return {
      accountId,
      belotag: acc.belotag,
      balances: { USDC: round2(acc.balances.USDC), ARS: round2(acc.balances.ARS) },
      yield: { USDC: round2(acc.yieldVault.USDC), earnedUSDC: round2(acc.yieldVault.earned), apy: this.usdcApy },
    };
  }

  get_fx_quote({ from, to, amount }) {
    if (!['USDC', 'ARS'].includes(from) || !['USDC', 'ARS'].includes(to) || from === to) throw new Error('Par de monedas no soportado');
    const mid = this.midRate();
    // El usuario siempre paga el spread.
    const rate = from === 'USDC' ? mid * (1 - this.spread) : 1 / (mid * (1 + this.spread));
    const quote = { quoteId: randomUUID(), from, to, amountIn: round2(amount), rate, amountOut: round2(amount * rate), midRate: mid, spread: this.spread, day: this.day };
    this.quotes.set(quote.quoteId, quote);
    return quote;
  }

  // Cotización inversa: cuántos USDC necesito para obtener `amountOut` ARS.
  quote_for_target({ to = 'ARS', amountOut }) {
    const mid = this.midRate();
    const rate = mid * (1 - this.spread);
    const amountIn = Math.ceil((amountOut / rate) * 100) / 100;
    return this.get_fx_quote({ from: 'USDC', to, amount: amountIn });
  }

  yield_withdraw({ accountId, amount }) {
    const acc = this.#acc(accountId);
    if (acc.yieldVault.USDC + 1e-9 < amount) throw new Error('Saldo insuficiente en rendimiento');
    acc.yieldVault.USDC -= amount;
    acc.balances.USDC += amount;
    return { ok: true, movedUSDC: round2(amount) };
  }

  yield_deposit({ accountId, amount }) {
    const acc = this.#acc(accountId);
    if (acc.balances.USDC + 1e-9 < amount) throw new Error('Saldo USDC insuficiente');
    acc.balances.USDC -= amount;
    acc.yieldVault.USDC += amount;
    return { ok: true, movedUSDC: round2(amount) };
  }

  convert({ accountId, quoteId }) {
    const acc = this.#acc(accountId);
    const q = this.quotes.get(quoteId);
    if (!q) throw new Error('Cotización inexistente');
    if (q.day !== this.day) throw new Error('Cotización vencida');
    if (acc.balances[q.from] + 1e-9 < q.amountIn) throw new Error(`Saldo ${q.from} insuficiente`);
    acc.balances[q.from] -= q.amountIn;
    acc.balances[q.to] += q.amountOut;
    this.quotes.delete(quoteId);
    return { ok: true, txId: 'fx_' + randomUUID().slice(0, 8), ...q };
  }

  pay_merchant({ accountId, payeeId, amount, currency = 'ARS', reference = '' }) {
    const acc = this.#acc(accountId);
    const payee = this.allPayees().find((p) => p.id === payeeId);
    if (!payee) throw new Error('Comercio no encontrado');
    if (acc.balances[currency] + 1e-6 < amount) throw new Error(`Saldo ${currency} insuficiente`);
    acc.balances[currency] -= amount;
    return { ok: true, txId: 'pay_' + randomUUID().slice(0, 8), payee: payee.name, amount: round2(amount), currency, reference, day: this.day };
  }

  // Código de retiro en efectivo para el beneficiario (sin necesidad de cuenta bancaria).
  create_cash_code({ accountId, amount, currency = 'ARS', beneficiary }) {
    const acc = this.#acc(accountId);
    if (acc.balances[currency] + 1e-6 < amount) throw new Error(`Saldo ${currency} insuficiente`);
    acc.balances[currency] -= amount;
    const code = String(Math.floor(100000 + Math.random() * 900000));
    return { ok: true, txId: 'cash_' + randomUUID().slice(0, 8), code, amount: round2(amount), currency, beneficiary, validDays: 3 };
  }

  #acc(id) {
    const a = this.accounts.get(id);
    if (!a) throw new Error('Cuenta inexistente: ' + id);
    return a;
  }
}
