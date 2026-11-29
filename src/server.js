// Servidor de la demo web (sin dependencias). npm start -> http://localhost:3000
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { Encargo } from './agent.js';
import { llmAvailable } from './llm.js';

const PUBLIC = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
let agent = new Encargo();

const body = (req) => new Promise((res, rej) => {
  let d = '';
  req.on('data', (c) => { d += c; if (d.length > 1e5) req.destroy(); });
  req.on('end', () => { try { res(d ? JSON.parse(d) : {}); } catch (e) { rej(e); } });
});

const routes = {
  'GET /api/state': async () => ({ ...agent.snapshot(), llm: await llmAvailable() }),
  'POST /api/request': async (b) => agent.handleRequest(String(b.text || ''), { hasAttachment: Boolean(b.hasAttachment) }),
  'POST /api/decide': async (b) => agent.decide(b.id, Boolean(b.approve)),
  'POST /api/rules': async (b) => agent.proposeRules(String(b.text || '')),
  'POST /api/proposal': async (b) => agent.confirmProposal(b.id, Boolean(b.accept)),
  'POST /api/advance': async (b) => agent.advanceDays(Math.max(1, Math.min(60, Number(b.days) || 1))),
  'POST /api/reset': async () => { agent = new Encargo(); return { ok: true }; },
};

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const handler = routes[`${req.method} ${url.pathname}`];
  try {
    if (handler) {
      const out = await handler(req.method === 'POST' ? await body(req) : {});
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      return res.end(JSON.stringify(out ?? null));
    }
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(await readFile(join(PUBLIC, 'index.html')));
    }
    res.writeHead(404).end('no encontrado');
  } catch (e) {
    res.writeHead(400, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
}).listen(process.env.PORT || 3000, () => console.log(`Encargo listo en http://localhost:${process.env.PORT || 3000}`));
