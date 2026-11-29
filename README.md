# Encargo: remesas con propósito

> **La plata no viaja hasta que hace falta.** Un agente financiero con **dos dueños**: quien envía la plata pone las reglas y quien la recibe pide en lenguaje natural lo que necesita. El agente paga **directo al comercio**, convierte **en el momento exacto del pago** y les explica a los dos qué hizo, por qué y con cuánta plata.

![demo](docs/demo.png)

🎥 **Video del pitch completo (problema, solución, demo y viabilidad):** [docs/video_completo.mp4](docs/video_completo.mp4)

🎬 **Solo la demo, narrada:** [docs/demo.mp4](docs/demo.mp4)

## El problema

Millones de latinoamericanos mantienen a su familia desde otro país. Hoy una remesa funciona así:

1. Mandan una suma fija a fin de mes y pagan entre 5 y 9% en comisión y tipo de cambio.
2. La plata llega en moneda local y **pierde valor** mientras espera (en Argentina, todos los días).
3. Quien envía no sabe si se pagó la luz o los remedios, y quien recibe tiene que pedir, justificar o esperar.
4. Las personas mayores que la reciben son el blanco número uno de las estafas telefónicas ("le hablo del banco…").

Los agentes de IA ya pueden mover dinero, pero todos los que existen tienen **un solo dueño**. La remesa familiar tiene **dos**, y nadie diseñó un agente para eso.

## La idea: un mandato compartido

| | Remesa tradicional | **Encargo** |
|---|---|---|
| Cuándo se convierte | Todo junto, el día 1 | Justo antes de cada pago, por el monto exacto |
| Dónde espera la plata | En pesos, devaluándose | En dólares digitales **generando rendimiento** (Belo) |
| A quién se paga | A la persona, en efectivo | Directo a la luz, la farmacia o el colegio (o un código de efectivo, dentro de un tope) |
| Control | Ninguno después de enviar | Reglas por sobre, topes, aprobación humana y bitácora inmutable |
| Explicación | Un comprobante | Un mensaje en lenguaje simple para **cada** dueño |
| Estafas | La plata ya está en la calle | El agente detecta el patrón, bloquea el pago y avisa a la familia |

**Rosa** (Rosario) le escribe al agente como le escribiría a su hija: *"me llegó la luz, son 38.500"*. No necesita cuenta bancaria ni aprender una app.
**Valentina** (Miami) deja US$1.500 en rendimiento y define reglas como *"en farmacia aprobá solo hasta 60 dólares"*.

## Qué lo hace distinto

1. **Agente con dos dueños.** Una persona financia y pone las reglas, la otra pide. El agente responde a las dos y le explica a cada una en sus palabras.
2. **Remesa justo a tiempo.** Los dólares rinden hasta el segundo en que se paga una factura, y se convierte exactamente lo necesario.
3. **"La IA propone, la política dispone".** El modelo de lenguaje (Claude) solo *interpreta* pedidos y reglas. Si se mueve plata o no lo decide un **motor de reglas determinístico** que se puede auditar y testear. Las cifras de las explicaciones salen de la operación real, nunca del modelo.
4. **Confianza progresiva con aprobación.** Después de varios pedidos legítimos con comprobante, el agente *propone* aprobar solo montos más altos, pero no se da más autonomía a sí mismo: la persona confirma.
5. **Reglas en lenguaje natural con confirmación.** Lo que escribe Valentina se traduce a un cambio concreto ("Salud · aprobación automática: 40 → 60") que se aplica solo cuando ella confirma.
6. **Escudo anti-estafa.** Los pedidos con señales de estafa telefónica se bloquean siempre, aunque el monto esté dentro del límite.
7. **Bitácora encadenada por hash.** Cada pedido, decisión y pago queda registrado. Si alguien la modifica después, se detecta.

## Cómo cumple los requisitos del reto

- **Reglas claras:** el mandato tiene presupuesto mensual, sobres (servicios, salud, educación, comida, efectivo) con tope mensual y umbral de autoaprobación, máximo por operación, solo comercios verificados, comprobante obligatorio por encima de cierto monto y límite de pedidos por día (`src/policy.js`).
- **Control humano:** todo lo que supera un umbral, viene sin comprobante, va a un comercio no verificado o se sale de lo habitual queda en **aprobación pendiente**. Al aprobar, los límites duros se vuelven a validar. Por MCP, aprobar requiere el PIN de la persona: un agente no puede aprobarse a sí mismo.
- **Transparencia:** cada operación genera dos explicaciones (para quien recibe y para quien envía) con el monto en pesos y en dólares, la cotización, lo que queda en el sobre, el ahorro frente a una remesa y el detalle de reglas verificadas y llamadas hechas a Belo.

## Arquitectura

```
 Rosa (chat) ──► interpreter.js ──► policy.js (determinístico) ──► agent.js ──► belo-sim.js
                  Claude u offline      auto / aprobación / rechazo                (MCP/API Belo)
 Valentina ◄── narrator.js ◄── ledger.js (cadena de hashes) ◄────────────────────────┘
```

| Archivo | Rol |
|---|---|
| `src/belo-sim.js` | Simula productos de Belo: USDC con rendimiento, cotización USDC↔ARS, pago a comercios y códigos de efectivo. La interfaz imita al MCP/API para cambiarla por la real. |
| `src/policy.js` | Mandato y motor de reglas. Confianza progresiva. |
| `src/interpreter.js` | Lenguaje natural → intención de pago / parche de reglas. Usa Claude con salida estructurada y, si no hay API key, un parser local. |
| `src/agent.js` | Orquesta: interpretar → evaluar → (aprobar) → cotizar → retirar del rendimiento → convertir → pagar → registrar → explicar. |
| `src/narrator.js` | Explicaciones en lenguaje simple con cifras exactas. |
| `src/ledger.js` | Bitácora inmutable encadenada por hash. |
| `src/server.js` + `public/index.html` | Demo web con tres vistas: Rosa, Agente y Valentina. |
| `src/mcp-server.js` | Servidor MCP: cualquier cliente (Claude Desktop, Claude Code) puede usar Encargo bajo el mismo mandato. |

## Cómo correrlo

Requiere Node 20+. No tiene dependencias obligatorias.

```bash
npm run demo     # demo de punta a punta en la terminal
```

```bash
npm start        # demo web en http://localhost:3000
```

```bash
npm test         # 11 tests del motor de reglas y los flujos
```

Para volver a grabar el video narrado (requiere Playwright, ffmpeg y [Piper TTS](https://github.com/rhasspy/piper) con la voz `es_MX-claude-high`):

1. Genera un `.wav` por escena con el texto de `scripts/narration.json` y un `durations.json` con la duración de cada uno en milisegundos.
2. Con el servidor corriendo, graba el video: `node scripts/record-demo.cjs http://localhost:3000 out out/durations.json`
3. Mezcla el audio: `python3 scripts/mix-narration.py out/<video>.webm out/marks.json out docs/demo.mp4`

Para que Claude interprete los pedidos (opcional):

```bash
npm install && ANTHROPIC_API_KEY=... npm start
```

Como servidor MCP (por ejemplo, en `claude_desktop_config.json`):

```json
{ "mcpServers": { "encargo": { "command": "node", "args": ["/ruta/encargo/src/mcp-server.js"], "env": { "ENCARGO_APPROVER_PIN": "4821" } } } }
```

## Camino a producción con Belo

1. Cambiar `belo-sim.js` por el MCP/API de Belo, que ya tiene los mismos productos: cuenta en USD digital, rendimiento, conversión y pagos.
2. Reemplazar el directorio de comercios por los pagos de servicios y las billeteras de Belo, y el chat por WhatsApp.
3. Sumar beneficiarios en México o Colombia: el mandato no depende de la moneda.
4. Modelo de negocio: spread de conversión más una suscripción "Encargo familiar". El fondeo queda en el producto de rendimiento de Belo.

## Datos

Todo es simulado: personas, comercios, cotizaciones y saldos. No usa datos reales de usuarios.

Licencia MIT.
