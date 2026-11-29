// Bitácora inmutable encadenada por hash: cada registro incluye el hash del anterior,
// así cualquier modificación posterior es detectable. Ambos dueños ven la misma bitácora.
import { createHash } from 'node:crypto';

export class Ledger {
  constructor() {
    this.entries = [];
  }

  append(entry) {
    const prevHash = this.entries.at(-1)?.hash || 'GENESIS';
    const body = { seq: this.entries.length + 1, at: new Date().toISOString(), ...entry, prevHash };
    const hash = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
    const rec = { ...body, hash };
    this.entries.push(rec);
    return rec;
  }

  verify() {
    let prev = 'GENESIS';
    for (const e of this.entries) {
      const { hash, ...body } = e;
      if (body.prevHash !== prev) return false;
      if (createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16) !== hash) return false;
      prev = hash;
    }
    return true;
  }
}
