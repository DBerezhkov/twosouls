// Админка: /admin под паролем ADMIN_PASSWORD (без переменной выключена).
// Список миров, просмотр и правка сохранения (герои, флаги, задания) как JSON.
// Править можно только мир, которого нет в памяти сервера (никто не играет): иначе автосохранение затрёт правку.
// Перед записью прежний файл копируется в <DATA_DIR>/backups.
import crypto from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import type { WorldSave } from '../../shared/types.ts';
import { allWorlds, backupWorld, getWorld, writeWorld } from './store.ts';

const PASSWORD = process.env.ADMIN_PASSWORD ?? '';

function auth(req: Request, res: Response, next: NextFunction) {
  const m = /^Basic (.+)$/.exec(req.headers.authorization ?? '');
  const pass = m ? Buffer.from(m[1], 'base64').toString('utf8').replace(/^[^:]*:/, '') : '';
  const a = crypto.createHash('sha256').update(pass).digest(), b = crypto.createHash('sha256').update(PASSWORD).digest();
  if (m && crypto.timingSafeEqual(a, b)) return next();
  // неверный пароль: пауза против перебора
  setTimeout(() => res.set('WWW-Authenticate', 'Basic realm="two-souls admin", charset="UTF-8"').status(401).send('Нужен пароль'), m ? 800 : 0);
}

/** Ошибка в сохранении, которую видно сразу; null - можно записывать. */
function badSave(s: unknown): string | null {
  const v = s as WorldSave;
  if (!v || typeof v !== 'object' || Array.isArray(v)) return 'сохранение должно быть объектом';
  if (!Array.isArray(v.players)) return 'нет массива players';
  if (!v.flags || typeof v.flags !== 'object') return 'нет объекта flags';
  if (!Array.isArray(v.questsDone)) return 'нет массива questsDone';
  for (const p of v.players) {
    if (!p) continue;
    if (!Number.isInteger(p.level) || p.level < 1 || p.level > 20) return `герой ${p.name}: level должен быть от 1 до 20`;
    if (typeof p.hp !== 'number' || typeof p.xp !== 'number') return `герой ${p.name}: hp и xp должны быть числами`;
    if (!Array.isArray(p.equipment)) return `герой ${p.name}: нет массива equipment`;
    for (const e of p.equipment) if (![0, 1, 2].includes(e.tier)) return `герой ${p.name}: tier снаряжения 0, 1 или 2`;
  }
  return null;
}

export function mountAdmin(app: Express, isLoaded: (id: string) => boolean) {
  if (!PASSWORD) return;
  const r = express.Router();
  r.use(auth);
  r.use(express.json({ limit: '5mb' }));
  r.get('/', (_req, res) => { res.type('html').send(PAGE); });
  r.get('/api/worlds', (_req, res) => {
    res.json(allWorlds().map(w => ({
      id: w.meta.id, code: w.meta.code, started: w.meta.started, createdAt: w.meta.createdAt,
      members: w.meta.members.map(m => m.name), loaded: isLoaded(w.meta.id),
      day: w.save?.day ?? 0, savedAt: w.save?.savedAt ?? 0,
      heroes: (w.save?.players ?? []).filter(Boolean).map(p => `${p.name}: ${p.cls}, ур. ${p.level}`),
    })).sort((a, b) => b.savedAt - a.savedAt));
  });
  r.get('/api/worlds/:id', (req, res) => {
    const w = getWorld(req.params.id);
    if (!w) return res.status(404).json({ error: 'мира нет' });
    res.json({ save: w.save, loaded: isLoaded(w.meta.id) });
  });
  r.put('/api/worlds/:id', (req, res) => {
    const w = getWorld(req.params.id);
    if (!w) return res.status(404).json({ error: 'мира нет' });
    if (!w.save) return res.status(400).json({ error: 'мир ещё не начат: править нечего' });
    if (isLoaded(w.meta.id)) return res.status(409).json({ error: 'в мире сейчас играют (или вышли меньше минуты назад): правка затрётся. Подождите, пока все выйдут.' });
    const err = badSave(req.body?.save);
    if (err) return res.status(400).json({ error: err });
    const backup = backupWorld(w.meta.id);
    writeWorld({ ...w, save: req.body.save as WorldSave });
    console.log(`[admin] мир ${w.meta.code} изменён, копия ${backup}`);
    res.json({ ok: true, backup });
  });
  app.use('/admin', r);
}

const PAGE = `<!DOCTYPE html><html lang="ru"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Две души: админка</title><style>
body { font: 14px system-ui, sans-serif; margin: 0; background: #1a140e; color: #f3ead2; }
header { padding: 10px 16px; background: #2a1e12; font-weight: bold; }
main { display: grid; grid-template-columns: 360px 1fr; gap: 12px; padding: 12px; height: calc(100vh - 64px); }
#list { overflow: auto; } .w { padding: 8px; border: 1px solid #6b4a24; border-radius: 6px; margin-bottom: 6px; cursor: pointer; }
.w.sel { background: #3a2a18; border-color: #e0b050; } .w small { opacity: .7; display: block; } .busy { color: #ff9a6a; }
#ed { display: flex; flex-direction: column; gap: 8px; min-height: 0; }
textarea { flex: 1; font: 12px monospace; background: #0f0b07; color: #e8e0c8; border: 1px solid #6b4a24; border-radius: 6px; padding: 8px; }
button { font: inherit; padding: 6px 14px; background: #8e4f22; color: #fff; border: 1px solid #c9913a; border-radius: 6px; cursor: pointer; }
#msg { min-height: 20px; } .err { color: #ff7a6a; } .ok { color: #8ae08a; }
</style></head><body><header>Две души: миры и герои</header><main>
<div id="list">Загрузка...</div>
<div id="ed"><div>Выберите мир слева. Править можно, когда в мире никто не играет. Перед записью сервер сохраняет копию в backups.</div>
<textarea id="txt" spellcheck="false" disabled></textarea>
<div><button id="save" disabled>Сохранить</button> <button id="reload" disabled>Отменить правки</button> <span id="msg"></span></div></div>
</main><script>
const $ = s => document.querySelector(s); let cur = null;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const msg = (t, cls) => { $('#msg').textContent = t; $('#msg').className = cls || ''; };
async function list() {
  const ws = await (await fetch('/admin/api/worlds')).json();
  $('#list').innerHTML = ws.map(w => '<div class="w' + (w.id === cur ? ' sel' : '') + '" data-id="' + w.id + '"><b>' + esc(w.code) + '</b> ' + esc(w.members.join(', ')) +
    (w.loaded ? ' <span class="busy">играют</span>' : '') + '<small>день ' + w.day + (w.savedAt ? ', сохранено ' + new Date(w.savedAt).toLocaleString('ru') : ', не начат') + '</small>' +
    '<small>' + esc(w.heroes.join('; ')) + '</small></div>').join('') || 'Миров нет';
  document.querySelectorAll('.w').forEach(el => el.onclick = () => open(el.dataset.id));
}
async function open(id) {
  cur = id; msg('');
  const d = await (await fetch('/admin/api/worlds/' + id)).json();
  $('#txt').value = JSON.stringify(d.save, null, 2); $('#txt').disabled = !d.save;
  $('#save').disabled = $('#reload').disabled = !d.save;
  if (d.loaded) msg('В мире сейчас играют: сохранить не получится, пока все не выйдут.', 'err');
  list();
}
$('#reload').onclick = () => cur && open(cur);
$('#save').onclick = async () => {
  let save; try { save = JSON.parse($('#txt').value); } catch (e) { return msg('Ошибка в JSON: ' + e.message, 'err'); }
  const r = await fetch('/admin/api/worlds/' + cur, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ save }) });
  const d = await r.json();
  if (d.ok) { msg('Сохранено. Копия прежней версии: ' + d.backup, 'ok'); list(); } else msg(d.error, 'err');
};
list();
</script></body></html>`;
