// Главное меню и лобби (HTML). После старта мира запускается игра.
import { CLASSES, type ClassId, type Gender } from '../../shared/config.ts';
import { heroFrontCanvas } from './game/heroSprites.ts';
import { call, getName, getToken, hello, setName, setToken, socket, type WorldSummary } from './net.ts';
import { startGame, stopUnloadWarning, type InitData } from './game/game.ts';
import { isTouch } from './game/stick.ts';

const ui = document.getElementById('ui')!;

// Телефон и планшет: игра горизонтальная. Android даёт закрепить поворот только во весь экран,
// поэтому по первому касанию просим весь экран и горизонталь; где нельзя (iPhone), в вертикали
// просто показывается просьба повернуть устройство (#rotate в index.html).
if (isTouch) {
  window.addEventListener('pointerup', () => {
    const lock = () => (window.screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape').catch(() => {});
    const el = document.documentElement;
    if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(lock, () => {});
    else lock();
  }, { once: true });
}
let currentWorld: string | null = null;
let inGame = false;
let firstConnect = true;

const h = (html: string) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild as HTMLElement; };
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function screen(el: HTMLElement) {
  ui.querySelector('.screen')?.remove();
  el.classList.add('screen');
  ui.appendChild(el);
  return el;
}

// ---------------- меню ----------------

async function showMenu(msg = '') {
  currentWorld = null;
  const res = await hello();
  const worlds = res.worlds ?? [];
  const params = new URLSearchParams(location.search);
  const joinCode = params.get('join') ?? '';
  const el = screen(h(`
    <div class="artscreen"><div class="art main">
      <input id="name" maxlength="16" placeholder="Как вас зовут?" aria-label="Ваше имя" value="${esc(getName())}">
      <button id="create" title="Создать игру"></button>
      <input id="code" maxlength="6" placeholder="КОД" aria-label="Код приглашения" value="${esc(joinCode)}">
      <button id="join" title="Присоединиться"></button>
      <button id="settings" title="Настройки"></button>
      <p class="err">${esc(msg)}</p>
      ${worlds.length ? `<div class="cont"><h3>Продолжить</h3><div class="worlds">${worlds.map(worldCard).join('')}</div></div>` : ''}
    </div></div>`));
  const nameInput = el.querySelector<HTMLInputElement>('#name')!;
  const needName = async () => {
    const n = nameInput.value.trim();
    if (!n) { nameInput.focus(); nameInput.classList.add('bad'); return false; }
    setName(n);
    await hello();
    return true;
  };
  el.querySelector('#create')!.addEventListener('click', async () => {
    if (!(await needName())) return;
    const r = await call('createWorld');
    if (r.error) return showMenu(r.error);
    enterWorld(r.id);
  });
  el.querySelector('#join')!.addEventListener('click', async () => {
    if (!(await needName())) return;
    const code = el.querySelector<HTMLInputElement>('#code')!.value.trim();
    if (!code) return;
    const r = await call('joinWorld', { code });
    if (r.error) return showMenu(r.error);
    history.replaceState(null, '', location.pathname);
    enterWorld(r.id);
  });
  el.querySelectorAll<HTMLElement>('[data-world]').forEach(b => b.addEventListener('click', async () => {
    if (!(await needName())) return;
    enterWorld(b.dataset.world!);
  }));
  // крестик: первый щелчок спрашивает «Удалить?», второй убирает игру из списка
  el.querySelectorAll<HTMLElement>('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Удалить?'; return; }
    const r = await call('hideWorld', { id: b.dataset.del });
    showMenu(r.error ?? '');
  }));
  el.querySelector('#settings')!.addEventListener('click', showSettings);
}

function worldCard(w: WorldSummary) {
  const who = w.levels.length
    ? w.levels.map(l => `${esc(l.name)}: ${CLASSES[l.cls as ClassId]?.name ?? ''}, ур. ${l.level}`).join(' · ')
    : `${esc(w.me)}${w.partner ? ' и ' + esc(w.partner) : ', ждём напарника'}`;
  return `<div class="wrow"><button class="world" data-world="${w.id}"><b>${w.started ? `День ${w.day}` : 'Лобби'}</b> <span>${who}</span><small>код ${w.code}</small></button>`
    + `<button class="del" data-del="${w.id}" title="Удалить из списка">×</button></div>`;
}

function showSettings() {
  const el = screen(h(`
    <div class="artscreen"><div class="art lobby">
      <h2>Настройки</h2>
      <p>Ключ профиля. Сохраните его, чтобы войти в свои миры с другого браузера или компьютера.</p>
      <input id="tok" value="${esc(getToken())}" style="width:70%">
      <div class="btns"><button id="save">Сохранить ключ</button><button id="back">Назад</button></div>
    </div></div>`));
  el.querySelector('#back')!.addEventListener('click', () => showMenu());
  el.querySelector('#save')!.addEventListener('click', () => {
    const t = el.querySelector<HTMLInputElement>('#tok')!.value.trim();
    if (/^[a-zA-Z0-9-]{16,64}$/.test(t)) { setToken(t); showMenu('Ключ сохранён'); }
  });
}

// ---------------- лобби ----------------

interface LobbyState {
  id: string; code: string; started: boolean; you: number; testMode?: boolean; soloStart?: boolean;
  members: { slot: number; name: string; cls: ClassId | null; gender: Gender | null; ready: boolean; online: boolean }[];
}

let lobbyEl: HTMLElement | null = null;

async function enterWorld(id: string) {
  currentWorld = id;
  const r = await call('enterWorld', { id });
  if (r.error) return showMenu(r.error);
  if (r.lobby) {
    lobbyEl = screen(h(`<div class="artscreen"><div class="art lobby"><h2>Подготовка</h2><p>Подключение...</p></div></div>`));
  }
}

socket.on('lobby', (st: LobbyState) => {
  if (!lobbyEl || st.id !== currentWorld) return;
  renderLobby(st);
});

socket.on('started', ({ id }: { id: string }) => {
  lobbyEl = null;
  enterWorld(id);
});

function renderLobby(st: LobbyState) {
  const me = st.members.find(m => m.slot === st.you)!;
  const other = st.members.find(m => m.slot !== st.you);
  const link = `${location.origin}${location.pathname}?join=${st.code}`;
  const el = screen(h(`
    <div class="artscreen"><div class="art lobby">
      <h2>Выбор героев</h2>
      <div class="invite">Код приглашения: <b>${st.code}</b>
        <button id="copy">Скопировать ссылку</button></div>
      <p class="sub">${other ? `${esc(other.name)} ${other.online ? 'здесь' : 'не в сети'}${other.cls ? `, выбрал(а): ${CLASSES[other.cls].name}` : ''}${other.ready ? ' ✔ готов(а)' : ''}`
        : (st.testMode ? 'Тестовый режим: можно начать одному, нажмите «Готов!». Или отправьте код напарнику.' : st.soloStart ? 'Можно начать одному: нажмите «Готов!». Или отправьте код напарнику и дождитесь его.' : 'Отправьте код или ссылку напарнику. Начать новую игру можно только вдвоём.')}</p>
      <div class="picks"></div>
      <div class="desc"></div>
      <div class="btns">
        <button id="ready" class="big" ${me.cls ? '' : 'disabled'}>${me.ready ? 'Не готов' : 'Готов!'}</button>
        <button id="back" class="link">В меню</button>
      </div>
    </div></div>`));
  lobbyEl = el;
  const picks = el.querySelector('.picks')!;
  for (const cls of ['knight', 'mage'] as ClassId[]) {
    for (const g of ['m', 'f'] as Gender[]) {
      const taken = other?.cls === cls;
      const sel = me.cls === cls && me.gender === g;
      const card = h(`<button class="pick ${sel ? 'sel' : ''}" ${taken ? 'disabled' : ''}>
        <b>${CLASSES[cls].name}</b><small>${g === 'm' ? (cls === 'knight' ? 'рыцарь' : 'волшебник') : (cls === 'knight' ? 'воительница' : 'волшебница')}</small>
        ${taken ? '<i>занято</i>' : ''}</button>`);
      card.insertBefore(heroFrontCanvas(cls, g, 1, 1.6), card.firstChild);
      card.addEventListener('click', () => socket.emit('lobbyPick', { cls, gender: g }));
      picks.appendChild(card);
    }
  }
  el.querySelector('.desc')!.textContent = me.cls ? CLASSES[me.cls].description : 'Один играет рыцарем, другой волшебником. Внешность на выбор.';
  el.querySelector('#ready')!.addEventListener('click', () => socket.emit('lobbyReady', { ready: !me.ready }));
  el.querySelector('#copy')!.addEventListener('click', async (e) => {
    try { await navigator.clipboard.writeText(link); (e.target as HTMLElement).textContent = 'Скопировано'; }
    catch { prompt('Ссылка для напарника:', link); }
  });
  el.querySelector('#back')!.addEventListener('click', () => { socket.emit('leaveLobby'); lobbyEl = null; showMenu(); });
}

// ---------------- игра ----------------

socket.on('init', (d: InitData) => {
  ui.querySelector('.screen')?.remove();
  lobbyEl = null;
  inGame = true;
  startGame(d, () => { inGame = false; currentWorld = null; showMenu(); });
});

socket.on('kicked', (msg: string) => {
  inGame = false; currentWorld = null;
  socket.disconnect();
  stopUnloadWarning();
  document.body.innerHTML = `<div class="kicked"><p>${esc(msg)}</p><button onclick="location.reload()">Вернуться сюда</button></div>`;
});

/** Сервер обновили, а вкладка открыта со старой сборкой: старый код просит удалённые картинки (зелёные квадраты).
 *  При каждом подключении сверяем имя скрипта в свежем index.html со своим и перезагружаемся, если оно другое. */
async function reloadIfStale(): Promise<boolean> {
  const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src^="/assets/"]')?.getAttribute('src'); // нет - режим разработки
  try {
    const html = await (await fetch(location.pathname, { cache: 'no-store' })).text();
    const fresh = html.match(/<script[^>]*type="module"[^>]*src="([^"]+)"/)?.[1];
    const last = Number(sessionStorage.getItem('staleReload') ?? 0);
    if (!mine || !fresh || fresh === mine || Date.now() - last < 60000) return false;
    sessionStorage.setItem('staleReload', String(Date.now()));
    stopUnloadWarning();
    location.reload();
    return true;
  } catch { return false; }
}

socket.on('connect', async () => {
  if (await reloadIfStale()) return;
  if (firstConnect) { firstConnect = false; showMenu(); return; }
  // переподключение после обрыва: возвращаемся туда же
  await hello();
  if (currentWorld) enterWorld(currentWorld);
});

socket.on('disconnect', () => {
  if (inGame) document.body.classList.add('offline');
});
socket.on('connect', () => document.body.classList.remove('offline'));
