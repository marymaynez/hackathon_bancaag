import { test } from 'node:test';
import assert from 'node:assert/strict';
process.env.ENCARGO_OFFLINE = '1';
const { Encargo } = await import('../src/agent.js');
const { extractAmount, localParseRules } = await import('../src/interpreter.js');

test('lee montos en formato argentino', () => {
  assert.equal(extractAmount('son 38.500 pesos').amount, 38500);
  assert.equal(extractAmount('necesito 120 mil').amount, 120000);
  assert.equal(extractAmount('$ 12.400,50').amount, 12400.5);
  assert.deepEqual(extractAmount('US$ 40'), { amount: 40, currency: 'USD' });
});

test('paga automático si cumple todas las reglas', async () => {
  const a = new Encargo();
  const r = await a.handleRequest('la factura de la luz, 38.500', { hasAttachment: true });
  assert.equal(r.status, 'paid');
  assert.equal(r.envelope, 'servicios');
  assert.ok(a.ledger.verify());
});

test('pide aprobación por encima del umbral y paga tras el OK', async () => {
  const a = new Encargo();
  const r = await a.handleRequest('dentista presupuesto 145.000');
  assert.equal(r.status, 'needs_approval');
  const before = a.snapshot().balances.yield.USDC;
  const d = await a.decide(r.approvalId, true);
  assert.equal(d.status, 'paid');
  assert.ok(a.snapshot().balances.yield.USDC < before);
});

test('rechazo humano no mueve plata', async () => {
  const a = new Encargo();
  const r = await a.handleRequest('dentista presupuesto 145.000');
  const before = a.snapshot().balances.yield.USDC;
  await a.decide(r.approvalId, false);
  assert.equal(a.snapshot().balances.yield.USDC, before);
});

test('rechaza lo que excede el sobre', async () => {
  const a = new Encargo();
  const r = await a.handleRequest('necesito 120 mil en efectivo');
  assert.equal(r.status, 'denied');
});

test('no paga si no identifica comercio', async () => {
  const a = new Encargo();
  const r = await a.handleRequest('mandale 50.000 a mi vecino');
  assert.equal(r.status, 'denied');
});

test('reglas en lenguaje natural requieren confirmación', async () => {
  const a = new Encargo();
  const p = await a.proposeRules('en farmacia aprobá solo hasta 60 dólares');
  assert.equal(a.mandate.envelopes.salud.autoApproveUSD, 40);
  a.confirmProposal(p.id, true);
  assert.equal(a.mandate.envelopes.salud.autoApproveUSD, 60);
});

test('parser local de reglas', () => {
  assert.deepEqual(localParseRules('para la luz y el gas hasta 150 dolares por mes'), [{ path: 'envelopes.servicios.limitUSD', to: 150 }]);
});

test('confianza progresiva solo propone, no cambia sola', async () => {
  const a = new Encargo();
  for (let i = 0; i < 3; i++) { await a.handleRequest('factura de la luz 20.000', { hasAttachment: true }); a.advanceDays(1); }
  const s = a.snapshot();
  assert.equal(s.mandate.envelopes.servicios.autoApproveUSD, 60);
  assert.ok(s.proposals.some((p) => p.kind === 'trust'));
});

test('bloquea señales de estafa', async () => {
  const a = new Encargo();
  const r = await a.handleRequest('Mandale 80.000 a un señor que me llamó del banco');
  assert.equal(r.status, 'denied');
  assert.ok(r.checks.some((c) => c.rule === 'alerta_estafa'));
});

test('regla compuesta hereda el sobre de la frase anterior', () => {
  assert.deepEqual(localParseRules('En efectivo dejale hasta 100 dólares por mes y aprobá solo hasta 60'), [
    { path: 'envelopes.libre.limitUSD', to: 100 },
    { path: 'envelopes.libre.autoApproveUSD', to: 60 },
  ]);
});
