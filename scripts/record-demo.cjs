// Graba el video de la demo con subtítulos en pantalla. Cada escena dura lo que su narración
// (scripts/narration.json). Escribe marks.json con el instante de cada escena para mezclar el audio.
// Uso: npm start   (en otra terminal)
//      node scripts/record-demo.cjs [url] [carpeta-salida] [durations.json]
const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

const URL = process.argv[2] || 'http://localhost:3000';
const OUT = process.argv[3] || path.join(__dirname, '..', 'docs');
const DUR = process.argv[4] ? JSON.parse(fs.readFileSync(process.argv[4], 'utf8')) : {};
const W = 1440, H = 900;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: OUT, size: { width: W, height: H } } });
  const page = await ctx.newPage();
  const t0 = Date.now();
  const wait = (ms) => page.waitForTimeout(ms);

  // --- sincronización con la narración ---
  const marks = [];
  let segEnd = 0;
  const seg = async (id) => {
    const now = Date.now();
    if (segEnd > now) await wait(segEnd - now);
    marks.push({ id, ms: Date.now() - t0 });
    segEnd = Date.now() + (DUR[id] ?? 3500) + 500;
  };
  const settle = async () => { const r = segEnd - Date.now(); if (r > 0) await wait(r); };

  await page.request.post(URL + '/api/reset', { data: {} });
  await page.goto(URL);
  await page.addStyleTag({ content: `
    #cap { position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 99; max-width: 1000px; width: calc(100% - 64px);
      background: rgba(20,20,18,.92); color: #fff; border-radius: 14px; padding: 16px 24px; font: 500 22px/1.35 system-ui, sans-serif;
      box-shadow: 0 8px 30px rgba(0,0,0,.25); text-align: center; pointer-events: none; }
    #cap small { display: block; font-size: 16px; color: #b9e6d8; margin-bottom: 4px; letter-spacing: .04em; text-transform: uppercase; }
    main { padding-bottom: 130px !important; } .scroll { max-height: 52vh !important; } .chips { display: none !important; }
    #card { position: fixed; inset: 0; z-index: 100; background: #14201c; color: #fff; display: flex; flex-direction: column; align-items: center;
      justify-content: center; text-align: center; font-family: system-ui, sans-serif; transition: opacity .6s; padding: 48px; }
    #card h1 { font-size: 72px; margin: 0 0 12px; letter-spacing: -0.02em; }
    #card p { font-size: 28px; max-width: 900px; line-height: 1.4; margin: 8px 0; color: #d6ebe4; }
    #card .tag { color: #5cc0a4; font-size: 20px; text-transform: uppercase; letter-spacing: .12em; margin-bottom: 24px; }
    .hl { outline: 4px solid #e3a64a !important; outline-offset: 4px; border-radius: 12px; }
  ` });

  const showCard = (html) => page.evaluate((h) => { let c = document.getElementById('card'); if (!c) { c = document.createElement('div'); c.id = 'card'; document.body.append(c); } c.innerHTML = h; c.style.opacity = 1; }, html);
  const hideCard = async () => { await page.evaluate(() => { const c = document.getElementById('card'); c.style.opacity = 0; setTimeout(() => c.remove(), 600); }); await wait(700); };
  const cap = (step, text) => page.evaluate(([s, t]) => { let c = document.getElementById('cap'); if (!c) { c = document.createElement('div'); c.id = 'cap'; document.body.append(c); } c.innerHTML = (s ? `<small>${s}</small>` : '') + t; }, [step, text]);
  const hl = (sel) => page.evaluate((s) => { document.querySelectorAll('.hl').forEach((e) => e.classList.remove('hl')); if (s) document.querySelector(s)?.classList.add('hl'); }, sel);
  const ask = async (text, attach) => {
    await hl('#reqForm');
    await page.click('#reqText');
    await page.keyboard.type(text, { delay: 40 });
    if (attach) { await wait(300); await page.check('#attach'); }
    await wait(500);
    await page.click('#reqForm button');
    await wait(800);
    await hl(null);
  };

  // ---- Intro ----
  await showCard(`<div class="tag">Hackathon · Reto Belo · Banca agéntica</div><h1>Encargo</h1><p>Remesas con propósito: un agente con <b>dos dueños</b>.</p><p>La plata no viaja hasta que hace falta.</p>`);
  await wait(800); await seg('intro'); await settle();
  await showCard(`<p><b>Valentina</b> vive en Miami y mantiene a su mamá.</p><p><b>Rosa</b> vive en Rosario y necesita pagar sus cuentas.</p><p style="color:#9fc9bb">Valentina deja dólares digitales en Belo generando rendimiento y define las reglas.<br>Rosa le pide al agente lo que necesita, por chat.</p>`);
  await seg('personas'); await settle(); await hideCard();

  await seg('reglas'); await cap('Las reglas', 'Sobres con tope mensual y un monto hasta el que el agente aprueba solo.'); await hl('#sender'); await settle(); await hl(null);

  // ---- 1. Pago automático ----
  await seg('luz1'); await cap('1 · Pago automático', 'Rosa avisa que llegó la factura de la luz y la adjunta.');
  await ask('Hija, me llegó la factura de la luz, son 38.500 pesos', true);
  await seg('luz2'); await cap('1 · Pago automático', 'Cumple todas las reglas: convierte solo lo justo y paga directo a la empresa de luz.'); await hl('#chat');
  await seg('luz3');
  await page.evaluate(() => { const d = document.querySelector('#sender .note details'); if (d) d.open = true; document.querySelector('#sender .note')?.scrollIntoView({ block: 'center' }); });
  await hl('#sender .note');
  await cap('1 · Transparencia', 'Valentina recibe cuánto, a qué cotización, cuánto queda en el sobre y qué reglas se verificaron.');
  await settle(); await hl(null);

  // ---- 2. Aprobación humana ----
  await page.evaluate(() => (document.getElementById('sender').scrollTop = 0));
  await seg('dent1'); await cap('2 · Control humano', 'Rosa pide algo más grande: el dentista.');
  await ask('Tengo que pagar el dentista, me pasaron un presupuesto de 145.000', true);
  await seg('dent2'); await hl('#sender .card.warn'); await cap('2 · Control humano', 'Supera lo que el agente aprueba solo: le pide el OK a Valentina y le explica por qué.');
  await settle(); await page.hover('[data-approve]'); await wait(700);
  await seg('dent3'); await page.click('[data-approve]'); await wait(600); await hl('#chat');
  await cap('2 · Control humano', 'Valentina aprueba y el agente paga directo a la clínica.');
  await settle(); await hl(null);

  // ---- 3. Estafa ----
  await seg('scam1'); await cap('3 · Escudo anti-estafa', 'A Rosa la llamó alguien que dice ser "del banco"…');
  await ask('Mandale 80.000 a un señor que me llamó del banco', false);
  await seg('scam2'); await hl('#chat'); await cap('3 · Escudo anti-estafa', 'Detecta la estafa, no mueve dinero y avisa a Valentina para que la llame.');
  await settle(); await hl(null);

  // ---- 4. Reglas en lenguaje natural ----
  await page.evaluate(() => (document.getElementById('sender').scrollTop = 0));
  await seg('rule1'); await cap('4 · Reglas en lenguaje natural', 'Valentina cambia una regla escribiendo como habla.'); await hl('#ruleForm');
  await page.click('#ruleText'); await page.keyboard.type('En efectivo dejale hasta 100 dólares por mes y aprobá solo hasta 60', { delay: 40 });
  await wait(400); await page.click('#ruleForm button'); await wait(600);
  await seg('rule2'); await hl('#sender .card.warn'); await cap('4 · Reglas en lenguaje natural', 'Traduce el cambio exacto y no lo aplica hasta que ella confirma.');
  await settle(); await page.click('[data-accept]'); await wait(500);
  await seg('rule3'); await hl('#ledger'); await cap('4 · Reglas en lenguaje natural', 'Regla vigente y registrada en la bitácora.'); await settle(); await hl(null);

  // ---- 5. Tiempo y efectivo ----
  await seg('time'); await hl('#stats'); await cap('5 · La plata rinde mientras espera', 'Pasan los días: crece el rendimiento y el ahorro frente a una remesa tradicional.');
  await wait(1500); await page.click('#adv7'); await wait(2000); await page.click('#adv7'); await settle(); await hl(null);
  await seg('cash'); await cap('5 · Efectivo dentro del nuevo límite', 'Rosa recibe un código de retiro: no necesita cuenta bancaria.');
  await ask('Necesito 50 mil en efectivo para la feria', false); await hl('#chat'); await settle(); await hl(null);

  await seg('ledger'); await hl('#ledger'); await cap('Auditable', 'Cada pedido, decisión y pago queda en una bitácora encadenada por hash.'); await settle(); await hl(null);
  await page.evaluate(() => document.getElementById('cap')?.remove());

  // ---- Cierre ----
  await showCard(`<div class="tag">Encargo</div><h1 style="font-size:52px">La IA propone, las reglas disponen,<br>la familia decide.</h1>
    <p>Reglas claras · Aprobación humana · Explicación en lenguaje simple</p>
    <p style="color:#9fc9bb;font-size:22px">Construido sobre productos tipo Belo: dólares digitales, rendimiento, conversión y pagos · MCP</p>
    <p style="color:#9fc9bb;font-size:22px">github.com/marymaynez/hackathon_bancaag</p>`);
  await wait(700); await seg('outro'); await settle(); await wait(1500);

  const video = page.video();
  await ctx.close();
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'marks.json'), JSON.stringify(marks, null, 1));
  console.log('Video:', await video.path());
})();
