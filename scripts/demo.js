// Demo de punta a punta en la terminal: npm run demo
import { Encargo } from '../src/agent.js';
import { llmAvailable } from '../src/llm.js';

const c = { dim: (s) => `\x1b[2m${s}\x1b[0m`, b: (s) => `\x1b[1m${s}\x1b[0m`, g: (s) => `\x1b[32m${s}\x1b[0m`, y: (s) => `\x1b[33m${s}\x1b[0m`, r: (s) => `\x1b[31m${s}\x1b[0m`, cy: (s) => `\x1b[36m${s}\x1b[0m` };
const agent = new Encargo();
let seen = 0;
const flush = () => {
  for (const m of agent.messages.slice(seen)) {
    if (m.to === 'agent_from_beneficiary') console.log(`\n${c.b('👵 Rosa:')} ${m.text}`);
    else if (m.to === 'beneficiary') console.log(`${c.cy('🤖 → Rosa:')} ${m.text}`);
    else {
      console.log(`${c.y('🤖 → Valentina:')} ${m.text}`);
      if (m.steps) for (const s of m.steps) console.log(c.dim(`     · ${s.tool}: ${s.out}`));
      if (m.checks) for (const k of m.checks) console.log(c.dim(`     ${k.ok ? '✓' : '✗'} ${k.detail}`));
    }
  }
  seen = agent.messages.length;
};
const status = (r) => console.log(r.status === 'paid' ? c.g('   ⇒ PAGADO') : r.status === 'needs_approval' ? c.y('   ⇒ ESPERA APROBACIÓN') : r.status === 'denied' ? c.r('   ⇒ RECHAZADO') : `   ⇒ ${r.status}`);

console.log(c.b('\nENCARGO · remesas con propósito'));
console.log(c.dim(`Intérprete: ${(await llmAvailable()) ? 'Claude' : 'local (sin API key)'} · Reglas: motor determinístico`));
const s0 = agent.snapshot();
console.log(`Fondo de Valentina en rendimiento: US$${s0.balances.yield.USDC} · ARS/US$ ${s0.rate.toFixed(2)}`);

console.log(c.b('\n1) Pago automático dentro de las reglas'));
status(await agent.handleRequest('Hija, me llegó la factura de la luz, son 38.500 pesos', { hasAttachment: true })); flush();

console.log(c.b('\n2) Pago grande → aprobación humana'));
const r2 = await agent.handleRequest('Tengo que pagar el dentista, me pasaron un presupuesto de 145.000'); status(r2); flush();
console.log(c.b('\n   Valentina aprueba desde su celular…'));
status(await agent.decide(r2.approvalId, true)); flush();

console.log(c.b('\n3) Pedido fuera de límites → rechazo explicado'));
status(await agent.handleRequest('Necesito 120 mil en efectivo')); flush();

console.log(c.b('\n4) Valentina cambia reglas en lenguaje natural (con confirmación)'));
const p = await agent.proposeRules('En efectivo dejale hasta 100 dólares por mes y aprobá solo hasta 60 en efectivo'); flush();
if (p) { agent.confirmProposal(p.id, true); flush(); }

console.log(c.b('\n5) Pasan 15 días: los dólares siguen rindiendo'));
agent.advanceDays(15);
status(await agent.handleRequest('Ahora sí, necesito 50 mil en efectivo para la feria')); flush();

const s = agent.snapshot();
console.log(c.b('\nResumen'));
console.log(`Pagado: US$${s.stats.paidUSD.toFixed(2)} en ${s.stats.payments} operaciones · Ahorro vs remesa tradicional: US$${s.stats.savedUSD.toFixed(2)} · Rendimiento ganado: US$${s.stats.yieldEarnedUSD.toFixed(2)}`);
console.log(`Bitácora: ${s.ledger.length} registros, cadena de hashes ${s.ledgerValid ? c.g('válida') : c.r('ROTA')}`);
