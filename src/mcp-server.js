// Servidor MCP (stdio, JSON-RPC 2.0) que expone Encargo como herramientas para
// cualquier cliente MCP (Claude Desktop, Claude Code, etc.).
// Así otro agente puede usar Encargo, pero SIEMPRE bajo el mismo mandato y
// sin poder aprobar en nombre de la persona: `encargo_decide` exige el PIN humano.
//
// Configuración de ejemplo (claude_desktop_config.json):
//   { "mcpServers": { "encargo": { "command": "node", "args": ["/ruta/encargo/src/mcp-server.js"],
//                                  "env": { "ENCARGO_APPROVER_PIN": "4821" } } } }
import { createInterface } from 'node:readline';
import { Encargo } from './agent.js';

const agent = new Encargo();
const PIN = process.env.ENCARGO_APPROVER_PIN || '0000';

const TOOLS = [
  { name: 'encargo_request', description: 'Pedido de la familia en lenguaje natural (ej. "llegó la luz, 38.500"). El agente valida contra el mandato y paga, pide aprobación o rechaza.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, hasAttachment: { type: 'boolean' } }, required: ['text'] },
    run: (a) => agent.handleRequest(a.text, { hasAttachment: a.hasAttachment }) },
  { name: 'encargo_decide', description: 'Aprobar o rechazar un pago pendiente. Requiere el PIN de la persona que envía: un agente no puede autoaprobarse.',
    inputSchema: { type: 'object', properties: { approvalId: { type: 'string' }, approve: { type: 'boolean' }, pin: { type: 'string' } }, required: ['approvalId', 'approve', 'pin'] },
    run: (a) => { if (a.pin !== PIN) throw new Error('PIN incorrecto: solo la persona puede aprobar'); return agent.decide(a.approvalId, a.approve); } },
  { name: 'encargo_propose_rules', description: 'Propone cambios al mandato desde lenguaje natural. No se aplican hasta confirmar.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    run: (a) => agent.proposeRules(a.text) },
  { name: 'encargo_state', description: 'Mandato vigente, sobres, saldos, pendientes y bitácora.',
    inputSchema: { type: 'object', properties: {} },
    run: () => { const s = agent.snapshot(); return { day: s.day, envelopes: s.envelopes, balances: s.balances, pending: s.pending, proposals: s.proposals, stats: s.stats, lastMessages: s.messages.slice(-6) }; } },
  { name: 'belo_get_balances', description: 'Saldos (simulados) de la cuenta de quien envía.',
    inputSchema: { type: 'object', properties: {} },
    run: () => agent.sim.get_balances({ accountId: agent.mandate.sender.accountId }) },
  { name: 'belo_get_fx_quote', description: 'Cotización (simulada) USDC↔ARS.',
    inputSchema: { type: 'object', properties: { from: { type: 'string' }, to: { type: 'string' }, amount: { type: 'number' } }, required: ['from', 'to', 'amount'] },
    run: (a) => agent.sim.get_fx_quote(a) },
];

const send = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');

createInterface({ input: process.stdin }).on('line', async (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined) return; // notificación
  try {
    if (method === 'initialize') {
      return send({ jsonrpc: '2.0', id, result: { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'encargo', version: '0.1.0' } } });
    }
    if (method === 'tools/list') {
      return send({ jsonrpc: '2.0', id, result: { tools: TOOLS.map(({ run, ...t }) => t) } });
    }
    if (method === 'tools/call') {
      const tool = TOOLS.find((t) => t.name === params.name);
      if (!tool) throw new Error('Herramienta desconocida');
      try {
        const out = await tool.run(params.arguments || {});
        return send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: JSON.stringify(out, null, 2) }] } });
      } catch (e) {
        return send({ jsonrpc: '2.0', id, result: { isError: true, content: [{ type: 'text', text: e.message }] } });
      }
    }
    if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: 'Método no soportado' } });
  } catch (e) {
    send({ jsonrpc: '2.0', id, error: { code: -32000, message: e.message } });
  }
});
