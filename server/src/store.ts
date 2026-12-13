// Хранилище миров. Все миры держатся в памяти, запись идёт в фоне:
// - задан DATABASE_URL (Railway Postgres): таблица worlds, в ней кроме полного сохранения (data) колонки
//   для просмотра в Railway: код, игроки, оба героя, день, время сохранения;
// - нет DATABASE_URL (локально, тесты): один JSON-файл на мир в DATA_DIR/worlds, запись атомарная (tmp + rename).
// При первом запуске с пустой таблицей миры из JSON-файлов переносятся в базу.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import { CLASSES } from '../../shared/config.ts';
import type { WorldFile } from '../../shared/types.ts';
import { migrateSave } from './migrate.ts';

export const DATA_ROOT = path.resolve(process.env.DATA_DIR ?? 'data');
const DIR = path.join(DATA_ROOT, 'worlds');
fs.mkdirSync(DIR, { recursive: true });

const files = new Map<string, WorldFile>();
const db = process.env.DATABASE_URL ? new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 }) : null;

const SCHEMA = `CREATE TABLE IF NOT EXISTS worlds (
  id text PRIMARY KEY,
  code text NOT NULL,
  players text NOT NULL DEFAULT '',
  hero_1 text,
  hero_2 text,
  day integer NOT NULL DEFAULT 0,
  started boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL,
  saved_at timestamptz,
  data jsonb NOT NULL
)`;

function addWorld(wf: WorldFile) {
  if (wf.save) wf.save = migrateSave(wf.save, wf.meta.createdAt); // старые сохранения поднимаются до текущей версии
  files.set(wf.meta.id, wf);
}

function readJsonFiles(): WorldFile[] {
  const out: WorldFile[] = [];
  for (const f of fs.readdirSync(DIR)) {
    if (!f.endsWith('.json')) continue;
    try { out.push(JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')) as WorldFile); }
    catch (e) { console.error('Не удалось прочитать мир', f, e); }
  }
  return out;
}

/** Колонки для просмотра в Railway: герой «Аня, рыцарь, ур. 6»; до старта - выбор в лобби. */
function row(wf: WorldFile) {
  const hero = (slot: number) => {
    const p = wf.save?.players[slot];
    if (p) return `${p.name}, ${CLASSES[p.cls].name.toLowerCase()}, ур. ${p.level}`;
    const m = wf.meta.members.find(x => x.slot === slot);
    return m ? `${m.name}${m.cls ? `, ${CLASSES[m.cls].name.toLowerCase()}` : ''} (лобби)` : null;
  };
  return [wf.meta.id, wf.meta.code, wf.meta.members.map(m => m.name).join(', '), hero(0), hero(1), wf.save?.day ?? 0,
    !!wf.meta.started, new Date(wf.meta.createdAt), wf.save?.savedAt ? new Date(wf.save.savedAt) : null, JSON.stringify(wf)];
}

const UPSERT = `INSERT INTO worlds (id, code, players, hero_1, hero_2, day, started, created_at, saved_at, data)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
  ON CONFLICT (id) DO UPDATE SET code = $2, players = $3, hero_1 = $4, hero_2 = $5, day = $6, started = $7, saved_at = $9, data = $10`;

/** Загрузить миры. Вызывается один раз до запуска сервера. */
export async function initStore() {
  if (!db) {
    for (const wf of readJsonFiles()) addWorld(wf);
    return;
  }
  await db.query(SCHEMA);
  const { rows } = await db.query<{ data: WorldFile }>('SELECT data FROM worlds');
  if (!rows.length) {
    const old = readJsonFiles();
    for (const wf of old) { addWorld(wf); await db.query(UPSERT, row(wf)); }
    if (old.length) console.log(`Перенесено в базу миров из JSON: ${old.length}`);
  } else for (const r of rows) addWorld(r.data);
  console.log(`Хранилище: PostgreSQL, миров ${files.size}`);
  // Railway при деплое шлёт SIGTERM: дописать очередь в базу и выйти
  process.once('SIGTERM', () => { void flush().finally(() => process.exit(0)); });
}

// ---- фоновая запись в базу: на мир хранится только последняя версия, ошибки повторяются ----
const pending = new Map<string, unknown[]>();
let flushing: Promise<void> | null = null;

function flush(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    while (pending.size) {
      const [id, params] = pending.entries().next().value!;
      pending.delete(id);
      try { await db!.query(UPSERT, params); }
      catch (e) {
        console.error('Не удалось записать мир в базу, повтор через 5 с', id, e);
        if (!pending.has(id)) pending.set(id, params);
        await new Promise(r => setTimeout(r, 5000));
      }
    }
  })().finally(() => { flushing = null; });
  return flushing;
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
  if (db) { pending.set(wf.meta.id, row(wf)); void flush(); return; } // row() снимает копию сразу: мир дальше меняется
  const file = path.join(DIR, `${wf.meta.id}.json`);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(wf));
  fs.renameSync(tmp, file);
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
