// Учёт игроков: кто заходил, под каким именем, когда впервые и в последний раз.
// Один файл players.json рядом с папкой миров, запись атомарная (tmp + rename).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_ROOT } from './store.ts';

export interface PlayerRecord { token: string; name: string; firstSeen: number; lastSeen: number; visits: number }

const FILE = path.join(DATA_ROOT, 'players.json');
const players = new Map<string, PlayerRecord>();

if (fs.existsSync(FILE)) {
  try {
    for (const p of JSON.parse(fs.readFileSync(FILE, 'utf8')) as PlayerRecord[]) players.set(p.token, p);
  } catch (e) {
    console.error('Не удалось прочитать', FILE, e);
  }
}

function save(): void {
  const tmp = `${FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify([...players.values()], null, 1));
  fs.renameSync(tmp, FILE);
}

export function touchPlayer(token: string, name: string): void {
  const now = Date.now();
  const p = players.get(token);
  if (p) { p.name = name; p.lastSeen = now; p.visits++; }
  else players.set(token, { token, name, firstSeen: now, lastSeen: now, visits: 1 });
  save();
}
