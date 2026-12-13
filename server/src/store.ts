// Хранилище миров: один JSON-файл на мир, запись атомарная (tmp + rename).
// Чтобы перейти на PostgreSQL, достаточно заменить этот модуль с тем же интерфейсом.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { WorldFile } from '../../shared/types.ts';
import { migrateSave } from './migrate.ts';

export const DATA_ROOT = path.resolve(process.env.DATA_DIR ?? 'data');
const DIR = path.join(DATA_ROOT, 'worlds');
fs.mkdirSync(DIR, { recursive: true });

const files = new Map<string, WorldFile>();

for (const f of fs.readdirSync(DIR)) {
  if (!f.endsWith('.json')) continue;
  try {
    const wf = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) as WorldFile;
    if (wf.save) wf.save = migrateSave(wf.save, wf.meta.createdAt); // старые сохранения поднимаются до текущей версии
    files.set(wf.meta.id, wf);
  } catch (e) {
    console.error('Не удалось прочитать мир', f, e);
  }
}

export function getWorld(id: string): WorldFile | undefined {
  return files.get(id);
}

export function findByCode(code: string): WorldFile | undefined {
  const c = code.trim().toUpperCase();
  for (const wf of files.values()) if (wf.meta.code === c) return wf;
  return undefined;
}

export function worldsOf(token: string): WorldFile[] {
  return [...files.values()].filter(w => w.meta.members.some(m => m.token === token));
}

export function writeWorld(wf: WorldFile): void {
  files.set(wf.meta.id, wf);
  const file = path.join(DIR, `${wf.meta.id}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(wf));
  fs.renameSync(tmp, file);
}

export function allWorlds(): WorldFile[] {
  return [...files.values()];
}

/** Копия файла мира в <DATA_DIR>/backups перед правкой из админки. Возвращает имя копии. */
export function backupWorld(id: string): string {
  const dir = path.join(DATA_ROOT, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const name = `${id}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const src = path.join(DIR, `${id}.json`);
  if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir, name));
  else fs.writeFileSync(path.join(dir, name), JSON.stringify(files.get(id)));
  return name;
}

export function newCode(): string {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (;;) {
    let s = '';
    for (let i = 0; i < 6; i++) s += abc[crypto.randomInt(abc.length)];
    if (!findByCode(s)) return s;
  }
}

export function newId(): string {
  return crypto.randomUUID();
}
