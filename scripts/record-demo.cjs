// Graba el video de la demo (sin audio, con subtítulos en pantalla).
// Uso: npm start (en otra terminal) y luego: node scripts/record-demo.cjs [url] [carpeta-salida]
const { chromium } = require('playwright');
const path = require('path');

const URL = process.argv[2] || 'http://localhost:3000';
const OUT = process.argv[3] || path.join(__dirname, '..', 'docs');
const W = 1440, H = 900;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: OUT, size: { width: W, height: H } } });
  const page = await ctx.newPage();
  const wait = (ms) => page.waitForTimeout(ms);

  await page.request.post(URL + '/api/reset', { data: {} });
  await page.goto(URL);
  await page.addStyleTag({ content: `
    #cap { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 99; max-width: 1000px; width: calc(100% - 64px);
      background: rgba(20,20,18,.92); color: #fff; border-radius: 14px; padding: 16px 24px; font: 500 22px/1.35 system-ui, sans-serif;
      box-shadow: 0 8px 30px rgba(0,0,0,.25); transition: opacity .3s; text-align: center; pointer-events: none; }
    main { padding-bottom: 130px !important; } .scroll { max-height: 52vh !important; } .chips { display: none !important; }
    #cap small { display: block; font-size: 16px; color: #b9e6d8; margin-bottom: 4px; letter-spacing: .04em; text-transform: uppercase; }
    #card { position: fixed; inset: 0; z-index: 100; background: #14201c; color: #fff; display: flex; flex-direction: column; align-items: center;
      justify-content: center; text-align: center; font-family: system-ui, sans-serif; transition: opacity .6s; padding: 48px; }
    #card h1 { font-size: 72px; margin: 0 0 12px; letter-spacing: -0.02em; }
    #card p { font-size: 28px; max-width: 900px; line-height: 1.4; margin: 8px 0; color: #d6ebe4; }
    #card .tag { color: #5cc0a4; font-size: 20px; text-transform: uppercase; letter-spacing: .12em; margin-bottom: 24px; }
    .hl { outline: 4px solid #e3a64a !important; outline-offset: 4px; border-radius: 12px; transition: outline .2s; }
  ` });

  const card = async (html, ms) => {
    await page.evaluate((h) => { let c = document.getElementById('card'); if (!c) { c = document.createElement('div'); c.id = 'card'; document.body.append(c); } c.innerHTML = h; c.style.opacity = 1; }, html);
    await wait(ms);
    await page.evaluate(() => { const c = document.getElementById('card'); c.style.opacity = 0; setTimeout(() => c.remove(), 600); });
    await wait(700);
  };
  const cap = async (step, text) => {
    await page.evaluate(([s, t]) => { let c = document.getElementById('cap'); if (!c) { c = document.createElement('div'); c.id = 'cap'; document.body.append(c); } c.innerHTML = (s ? `<small>${s}</small>` : '') + t; }, [step, text]);
  };
  const hl = async (sel, on = true) => page.evaluate(([s, o]) => document.querySelectorAll('.hl').forEach((e) => e.classList.remove('hl')) || (o && document.querySelector(s)?.classList.add('hl')), [sel, on]);
  const ask = async (text, attach) => {
    await hl('#reqForm');
    await page.click('#reqText');
    await page.keyboard.type(text, { delay: 45 });
    if (attach) { await wait(400); await page.check('#attach'); }
    await wait(700);
    await page.click('#reqForm button');
    await wait(900);
    await hl('', false);
  };
  const openFirstDetails = async (n = 2) => page.evaluate((n) => [...document.querySelectorAll('#sender .note details')].slice(0, n).forEach((d) => (d.open = true)), n);

  // ---- Intro ----
  await card(`<div class="tag">Hackathon · Reto Belo · Banca agéntica</div><h1>Encargo</h1><p>Remesas con propósito: un agente con <b>dos dueños</b>.</p><p>La plata no viaja hasta que hace falta.</p>`, 4500);
  await card(`<p><b>Valentina</b> vive en Miami y mantiene a su mamá.</p><p><b>Rosa</b> vive en Rosario y necesita pagar sus cuentas.</p><p style="color:#9fc9bb">Valentina deja dólares digitales en Belo generando rendimiento y define las reglas.<br>Rosa le pide al agente lo que necesita, por chat.</p>`, 6500);

  await cap('Las reglas', 'Valentina define sobres con tope mensual y hasta cuánto puede aprobar el agente solo.');
  await hl('#sender'); await wait(4500); await hl('', false);

  // ---- 1. Pago automático ----
  await cap('1 · Pago automático', 'Rosa avisa que llegó la factura de la luz y la adjunta.');
  await ask('Hija, me llegó la factura de la luz, son 38.500 pesos', true);
  await cap('1 · Pago automático', 'Cumple todas las reglas: el agente convierte solo lo justo y paga directo a la empresa de luz.');
  await hl('#chat'); await wait(3500);
  await openFirstDetails(1);
  await page.evaluate(() => { const n = document.querySelector('#sender .note'); n && n.scrollIntoView({ block: 'center' }); });
  await hl('#sender .note');
  await cap('1 · Transparencia', 'Valentina recibe la explicación: cuánto, en qué cotización, cuánto queda en el sobre y qué reglas se verificaron.');
  await wait(6000); await hl('', false);

  // ---- 2. Aprobación humana ----
  await page.evaluate(() => (document.getElementById('sender').scrollTop = 0));
  await cap('2 · Control humano', 'Ahora Rosa pide algo más grande: el dentista.');
  await ask('Tengo que pagar el dentista, me pasaron un presupuesto de 145.000', true);
  await hl('#sender .card.warn');
  await cap('2 · Control humano', 'Supera lo que el agente puede aprobar solo: le pide el OK a Valentina y le explica por qué.');
  await wait(5000);
  await page.hover('[data-approve]'); await wait(900);
  await page.click('[data-approve]'); await wait(900); await hl('', false);
  await cap('2 · Control humano', 'Valentina aprueba desde su celular y el agente paga directo a la clínica.');
  await hl('#chat'); await wait(4500); await hl('', false);

  // ---- 3. Estafa ----
  await cap('3 · Escudo anti-estafa', 'A Rosa la llamó alguien que dice ser "del banco"…');
  await ask('Mandale 80.000 a un señor que me llamó del banco', false);
  await hl('#chat');
  await cap('3 · Escudo anti-estafa', 'El agente detecta el patrón de estafa, no mueve plata y le avisa a Valentina para que la llame.');
  await wait(6000); await hl('', false);

  // ---- 4. Reglas en lenguaje natural ----
  await page.evaluate(() => (document.getElementById('sender').scrollTop = 0));
  await cap('4 · Reglas en lenguaje natural', 'Valentina cambia una regla escribiendo como habla.');
  await hl('#ruleForm');
  await page.click('#ruleText');
  await page.keyboard.type('En efectivo dejale hasta 100 dólares por mes', { delay: 45 });
  await wait(600); await page.click('#ruleForm button'); await wait(900);
  await hl('#sender .card.warn');
  await cap('4 · Reglas en lenguaje natural', 'El agente traduce el cambio exacto y no lo aplica hasta que ella confirma.');
  await wait(4500);
  await page.click('[data-accept]'); await wait(900); await hl('', false);
  await cap('4 · Reglas en lenguaje natural', 'Regla vigente. Queda registrada en la bitácora.');
  await hl('#ledger'); await wait(3500); await hl('', false);

  // ---- 5. Tiempo ----
  await cap('5 · La plata rinde mientras espera', 'Pasan los días: los dólares siguen generando rendimiento y el ahorro frente a una remesa tradicional se acumula.');
  await hl('#stats');
  await page.click('#adv7'); await wait(1500); await page.click('#adv7'); await wait(1500);
  await cap('5 · Efectivo dentro del nuevo límite', 'Rosa pide efectivo para la feria y recibe un código de retiro: no necesita cuenta bancaria.');
  await hl('', false);
  await ask('Necesito 50 mil en efectivo para la feria', false);
  await hl('#chat'); await wait(5000); await hl('', false);

  await cap('Auditable', 'Cada pedido, decisión y pago queda en una bitácora encadenada por hash: si alguien la modifica, se detecta.');
  await hl('#ledger'); await wait(5000); await hl('', false);
  await page.evaluate(() => document.getElementById('cap')?.remove());

  // ---- Cierre ----
  await card(`<div class="tag">Encargo</div><h1 style="font-size:52px">La IA propone, las reglas disponen,<br>la familia decide.</h1>
    <p>Reglas claras · Aprobación humana · Explicación en lenguaje simple</p>
    <p style="color:#9fc9bb;font-size:22px">Construido sobre productos tipo Belo: dólares digitales, rendimiento, conversión y pagos · MCP</p>
    <p style="color:#9fc9bb;font-size:22px">github.com/marymaynez/hackathon_bancaag</p>`, 6000);

  const video = page.video();
  await ctx.close();
  await browser.close();
  console.log('Video:', await video.path());
})();
