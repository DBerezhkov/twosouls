// Интерфейс поверх игры (HTML): портреты, задание, панель способностей, чат, голос, окна.
import { CLASSES, EQUIPMENT, ITEMS, TIER_MULT, TIER_NAMES, type ItemId } from '../../../shared/config.ts';
import { LOCATIONS, QUESTS, WORLD_MAP, type LocId } from '../../../shared/content.ts';
import type { ChatMsg, Inventory, PlayerPub } from '../../../shared/types.ts';
import { drawCharacter } from './art.ts';
import { CanvasPainter } from './painter.ts';
import { S } from './state.ts';
import { getSfxVolume, setSfxVolume, sfx } from './sound.ts';
import type { Voice } from './voice.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const h = (html: string) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild as HTMLElement; };

const HINTS: Record<string, string> = {
  move: 'Нажмите на землю, чтобы идти. Можно и клавишами WASD.',
  interact: 'Нажмите на кучу мусора: герой подойдёт и уберёт её. Мусор собирается на двоих.',
  repair: 'Нажмите на дом, чтобы построить его. Деревня восстановится вся сразу.',
  chest: 'Войдите в дом (нажмите на дверь) и откройте свой сундук.',
  equip: 'Снаряжение надето! Посмотреть его можно в инвентаре (клавиша I).',
  sleep: 'Сон в своей кровати сохраняет игру и начинает новый день. Если напарник в игре, ложиться нужно обоим.',
  travel: 'Выйдите в туман за калиткой: откроется карта мира.',
  attack_knight: 'Нажмите на врага, чтобы бить мечом (1). Удар щитом (2) оглушает и отвлекает врага на вас.',
  attack_mage: 'Нажмите на врага: огненный шар (1). Исцеление (2) или клик по портрету/герою лечит.',
  cook: 'Нажмите на горящий костёр, чтобы пожарить мясо. Жареное мясо (3) восстанавливает здоровье.',
  fishing: 'Нажмите «Забросить» (или пробел). Когда поплавок задёргается, жмите «Подсечь!».',
  downed: 'Вы без сознания. Напарник может подойти и поднять вас.',
};

export interface HudActions {
  attackNearest(): void;
  ability2(): void;
  eat(): void;
  emit(ev: string, d?: unknown): void;
  goToBed(): void;
  leave(): void;
}

export class Hud {
  root: HTMLElement;
  private ctxFn: (() => void) | null = null;
  private ctxLabel: string | null = null;
  private modalEl: HTMLElement | null = null;
  private modalKind = '';
  private hintTimer = 0;
  private timer = 0;
  private chatOpen = true;
  private unread = 0;
  private portraitKey: Record<number, string> = {};
  private chestState: Inventory = {};
  private sleepBanner: HTMLElement;
  private downedEl: HTMLElement;
  voice: Voice | null = null;

  constructor(private act: HudActions) {
    this.root = h(`
      <div id="hud">
        <div class="party"></div>
        <div class="topright"><div class="locname"></div><div class="day"></div><button class="mapbtn" title="Карта мира (M)">🗺 Карта</button></div>
        <div class="quest"></div>
        <div class="hotbar">
          <button class="ab ab1"><span class="ico"></span><span class="nm"></span><kbd>1</kbd><i class="cd"></i></button>
          <button class="ab ab2"><span class="ico"></span><span class="nm"></span><kbd>2</kbd><i class="cd"></i></button>
          <button class="ab meat"><span class="ico">🍖</span><span class="nm">x0</span><kbd>3</kbd><i class="cd"></i></button>
          <button class="ctx"><span></span><kbd>E</kbd></button>
        </div>
        <div class="chat open">
          <div class="chathead">Чат <b class="unread"></b><span class="voicebar">
            <button class="mic" title="Микрофон">🎙 выкл</button>
            <button class="pmute" title="Звук напарника">🔊</button>
            <input class="pvol" type="range" min="0" max="1" step="0.05" title="Громкость напарника">
            <em class="vstate"></em></span></div>
          <div class="msgs"></div>
          <input class="chatin" maxlength="300" placeholder="Сообщение... (Enter)">
        </div>
        <div class="sidebtns">
          <button class="inv" title="Инвентарь (I)">🎒</button>
          <button class="set" title="Настройки">⚙</button>
          <button class="exit" title="Выход">🚪</button>
        </div>
        <div class="toasts"></div>
        <div class="hint"></div>
        <div class="banner sleepb"></div>
        <div class="downed"><p>Вы без сознания.<br>Напарник может подойти и поднять вас.</p><button>Очнуться дома</button></div>
        <div class="fade"><div></div></div>
      </div>`);
    document.getElementById('ui')!.appendChild(this.root);
    this.sleepBanner = this.q('.sleepb');
    this.downedEl = this.q('.downed');
    this.q('.ab1').onclick = () => act.attackNearest();
    this.q('.ab2').onclick = () => act.ability2();
    this.q('.meat').onclick = () => act.eat();
    this.q('.ctx').onclick = () => this.ctxFn?.();
    this.q('.mapbtn').onclick = () => this.openWorldMap(null, () => {});
    this.q('.inv').onclick = () => this.openInventory();
    this.q('.set').onclick = () => this.openSettings();
    this.q('.exit').onclick = () => this.confirmExit();
    this.q('.downed button').onclick = () => act.emit('goHome');
    this.q('.chathead').onclick = (e) => {
      if ((e.target as HTMLElement).closest('.voicebar')) return;
      this.chatOpen = !this.chatOpen;
      this.q('.chat').classList.toggle('open', this.chatOpen);
      if (this.chatOpen) { this.unread = 0; this.q('.unread').textContent = ''; }
    };
    const inp = this.q<HTMLInputElement>('.chatin');
    inp.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const t = inp.value.trim();
        if (t) act.emit('chat', { text: t });
        inp.value = '';
        inp.blur();
      }
      if (e.key === 'Escape') inp.blur();
    });
    this.q('.mic').onclick = async () => {
      const err = await this.voice?.toggleMic();
      if (err) this.toast(err);
      this.renderVoice();
    };
    this.q('.pmute').onclick = () => { this.voice?.toggleMutePartner(); this.renderVoice(); };
    const vol = this.q<HTMLInputElement>('.pvol');
    vol.value = localStorage.getItem('twosouls_voicevol') ?? '1';
    vol.oninput = () => this.voice?.setVolume(Number(vol.value));
    window.addEventListener('keydown', this.onKey);
    this.timer = window.setInterval(() => this.tick(), 100);
  }

  destroy() {
    window.removeEventListener('keydown', this.onKey);
    clearInterval(this.timer);
    clearTimeout(this.hintTimer);
    this.root.remove();
  }

  private q<T extends HTMLElement = HTMLElement>(sel: string) { return this.root.querySelector(sel) as T; }

  isTyping() {
    const a = document.activeElement;
    return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
  }

  private onKey = (e: KeyboardEvent) => {
    if (this.isTyping()) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') { this.closeModal(); return; }
    if (k === 'enter') { e.preventDefault(); if (!this.chatOpen) this.q('.chathead').click(); this.q<HTMLInputElement>('.chatin').focus(); return; }
    if (this.modalEl && k !== 'i' && k !== 'm') return;
    if (k === '1') this.act.attackNearest();
    else if (k === '2') this.act.ability2();
    else if (k === '3') this.act.eat();
    else if (k === 'e' || k === 'у' || k === ' ') { e.preventDefault(); this.ctxFn?.(); }
    else if (k === 'i' || k === 'ш') this.modalKind === 'inv' ? this.closeModal() : this.openInventory();
    else if (k === 'm' || k === 'ь') this.modalKind === 'map' ? this.closeModal() : this.openWorldMap(null, () => {});
  };

  // ---------------- периодическое обновление ----------------

  private tick() {
    const mine = S.mine();
    if (!mine) return;
    this.renderParty();
    this.renderHotbar(mine);
    this.renderVoice();
    this.downedEl.classList.toggle('show', mine.pose === 'downed');
  }

  private portrait(pl: PlayerPub) {
    const c = document.createElement('canvas');
    c.width = 48; c.height = 48;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1.6, 0, 0, 1.6, 24, 70);
    drawCharacter(new CanvasPainter(ctx), { cls: pl.cls, gender: pl.gender, equip: pl.equip }, { dir: 0, t: 0, moving: false, pose: 'idle', attack: -1 });
    return c;
  }

  private renderParty() {
    const box = this.q('.party');
    const order = [...S.players()].sort((a, b) => (a.slot === S.slot ? -1 : b.slot === S.slot ? 1 : 0));
    for (const pl of order) {
      let card = box.querySelector<HTMLElement>(`[data-slot="${pl.slot}"]`);
      if (!card) {
        card = h(`<div class="pcard ${pl.slot === S.slot ? 'me' : 'partner'}" data-slot="${pl.slot}">
          <div class="por"></div><div class="info"><div class="nm"><b></b> <span class="lv"></span></div>
          <div class="bar hp"><i></i><em></em></div>${pl.slot === S.slot ? '<div class="bar xp"><i></i><em></em></div>' : '<div class="st"></div>'}</div></div>`);
        card.onclick = () => { if (S.mine()?.cls === 'mage') this.act.emit('skill', { skill: 'heal', target: pl.slot }); };
        box.appendChild(card);
      }
      const key = JSON.stringify([pl.cls, pl.gender, pl.equip]);
      if (this.portraitKey[pl.slot] !== key) {
        this.portraitKey[pl.slot] = key;
        const por = card.querySelector('.por')!;
        por.innerHTML = '';
        por.appendChild(this.portrait(pl));
      }
      card.querySelector('.nm b')!.textContent = pl.name;
      card.querySelector('.lv')!.textContent = `${CLASSES[pl.cls].name}, ур. ${pl.level}`;
      const hp = card.querySelector<HTMLElement>('.hp i')!;
      hp.style.width = `${(100 * pl.hp) / pl.maxHp}%`;
      card.querySelector('.hp em')!.textContent = `${pl.hp} / ${pl.maxHp}`;
      const xp = card.querySelector<HTMLElement>('.xp i');
      if (xp) { xp.style.width = `${(100 * pl.xp) / pl.xpNext}%`; card.querySelector('.xp em')!.textContent = `опыт ${pl.xp} / ${pl.xpNext}`; }
      const st = card.querySelector('.st');
      if (st) {
        const where = pl.status === 'offline' ? 'не в сети, спит дома' : pl.status === 'reconnecting' ? 'переподключается...' : LOCATIONS[pl.loc].name;
        st.innerHTML = `<i class="dot ${pl.status}"></i>${esc(where)}`;
      }
      card.classList.toggle('speaking', pl.slot === S.slot ? !!this.voice?.meSpeaking() : !!this.voice?.partnerSpeaking());
      card.classList.toggle('down', pl.pose === 'downed');
    }
  }

  private renderHotbar(mine: PlayerPub) {
    const knight = mine.cls === 'knight';
    const hasW = knight ? mine.equip.sword !== undefined : mine.equip.staff !== undefined;
    const has2 = knight ? mine.equip.shield !== undefined : mine.equip.staff !== undefined;
    const b1 = this.q('.ab1'), b2 = this.q('.ab2'), meat = this.q('.meat');
    b1.classList.toggle('hidden', !hasW);
    b2.classList.toggle('hidden', !has2);
    b1.querySelector('.ico')!.textContent = knight ? '⚔' : '🔥';
    b1.querySelector('.nm')!.textContent = knight ? 'Меч' : 'Огонь';
    b2.querySelector('.ico')!.textContent = knight ? '🛡' : '✚';
    b2.querySelector('.nm')!.textContent = knight ? 'Щит' : 'Лечение';
    const cd = (el: HTMLElement, key: string, total: number) => {
      const left = S.cd(key);
      el.querySelector<HTMLElement>('.cd')!.style.height = `${Math.min(100, (100 * left) / total)}%`;
    };
    cd(b2, knight ? 'shieldBash' : 'heal', knight ? 8000 : 6000);
    const n = S.me?.inventory.meat_cooked ?? 0;
    meat.classList.toggle('hidden', !n && !(S.me?.inventory.meat_raw));
    meat.querySelector('.nm')!.textContent = `x${n}`;
    cd(meat, 'eat', 5000);
    const ctx = this.q('.ctx');
    ctx.classList.toggle('hidden', !this.ctxLabel);
    ctx.classList.toggle('urgent', this.ctxLabel === 'Подсечь!');
    ctx.querySelector('span')!.textContent = this.ctxLabel ?? '';
  }

  renderVoice() {
    const v = this.voice;
    if (!v) return;
    const mic = this.q('.mic');
    mic.textContent = v.micOn ? '🎙 вкл' : '🎙 выкл';
    mic.classList.toggle('on', v.micOn);
    this.q('.pmute').textContent = v.partnerMuted ? '🔇' : '🔊';
    const partner = S.partner();
    this.q('.vstate').textContent = partner?.status === 'online' ? v.state : 'напарник не в сети';
  }

  setContext(label: string | null, fn?: () => void) {
    this.ctxLabel = label;
    this.ctxFn = label ? fn ?? null : null;
  }

  // ---------------- мир и задания ----------------

  renderWorld() {
    const w = S.world;
    if (!w) return;
    this.q('.locname').textContent = LOCATIONS[S.loc].name;
    this.q('.day').textContent = `День ${w.day}`;
    const qbox = this.q('.quest');
    if (!w.quest) {
      qbox.innerHTML = `<h4>Свободная игра</h4><p>Озеро спокойно. Рыбачьте, охотьтесь, отдыхайте у костра. Продолжение истории следует...</p>`;
      return;
    }
    const def = QUESTS.find(q => q.id === w.quest!.id)!;
    const st = def.steps[w.quest.step];
    let counter = '';
    if (st?.type === 'collect') counter = `${w.quest.counter} / ${w.questTotal}`;
    if (st?.type === 'clear') counter = `Осталось врагов: ${w.monstersLeft[st.loc] ?? '?'}`;
    const steps = def.steps.map((s, i) => `<li class="${i < w.quest!.step ? 'done' : i === w.quest!.step ? 'cur' : ''}">${esc(s.text)}</li>`).join('');
    qbox.innerHTML = `<h4>${esc(def.title)}</h4><ol>${steps}</ol>${counter ? `<div class="cnt">${counter}</div>` : ''}`;
  }

  // ---------------- сообщения ----------------

  toast(text: string) {
    const box = this.q('.toasts');
    const t = h(`<div class="toast">${esc(text)}</div>`);
    box.appendChild(t);
    while (box.children.length > 4) box.firstElementChild!.remove();
    setTimeout(() => t.classList.add('gone'), 2800);
    setTimeout(() => t.remove(), 3400);
  }

  hint(id: string) {
    let key = id;
    if (id === 'attack') key = S.mine()?.cls === 'mage' ? 'attack_mage' : 'attack_knight';
    if (id === 'attack' && !S.me?.equipment.length) return;
    const store = `twosouls_hints_${S.worldId}_${S.slot}`;
    const seen: string[] = JSON.parse(localStorage.getItem(store) ?? '[]');
    if (seen.includes(key) || !HINTS[key]) return;
    seen.push(key);
    localStorage.setItem(store, JSON.stringify(seen));
    const el = this.q('.hint');
    el.innerHTML = `💡 ${esc(HINTS[key])}`;
    el.classList.add('show');
    clearTimeout(this.hintTimer);
    this.hintTimer = window.setTimeout(() => el.classList.remove('show'), 11000);
    el.onclick = () => el.classList.remove('show');
  }

  addChat(m: ChatMsg, quiet = false) {
    const box = this.q('.msgs');
    const time = new Date(m.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    box.appendChild(h(`<div class="msg ${m.slot === S.slot ? 'mine' : ''}"><small>${time}</small> <b>${esc(m.name)}:</b> ${esc(m.text)}</div>`));
    while (box.children.length > 80) box.firstElementChild!.remove();
    box.scrollTop = box.scrollHeight;
    if (!quiet && m.slot !== S.slot) {
      sfx('chat');
      if (!this.chatOpen) { this.unread++; this.q('.unread').textContent = String(this.unread); }
    }
  }

  clearChat() { this.q('.msgs').innerHTML = ''; }

  partnerSleep(ready: boolean) {
    const b = this.sleepBanner;
    if (!ready) { b.classList.remove('show'); return; }
    b.innerHTML = `Напарник готов закончить день. <button>Пойти спать</button>`;
    b.querySelector('button')!.onclick = () => { this.act.goToBed(); };
    b.classList.add('show');
  }

  mySleep(on: boolean) {
    if (on) {
      const partner = S.partner();
      if (partner?.status === 'online') {
        this.sleepBanner.innerHTML = 'Вы легли спать. Ждём напарника...';
        this.sleepBanner.classList.add('show');
      }
    } else if (!this.sleepBanner.querySelector('button')) this.sleepBanner.classList.remove('show');
  }

  questDone(title: string, message: string, xp: number) {
    sfx('quest');
    const b = h(`<div class="qdone"><h3>${esc(title)}</h3><p>${esc(message)}</p><small>+${xp} опыта</small></div>`);
    this.root.appendChild(b);
    setTimeout(() => b.classList.add('gone'), 5000);
    setTimeout(() => b.remove(), 6000);
  }

  dayEnd(day: number) {
    const f = this.q('.fade');
    f.querySelector('div')!.textContent = `День ${day}`;
    f.classList.add('show');
    this.sleepBanner.classList.remove('show');
    setTimeout(() => f.classList.remove('show'), 2200);
  }

  // ---------------- окна ----------------

  closeModal() {
    this.modalEl?.remove();
    this.modalEl = null;
    this.modalKind = '';
  }

  private modal(kind: string, title: string, body: HTMLElement | string, wide = false) {
    this.closeModal();
    const m = h(`<div class="modal ${wide ? 'wide' : ''}"><div class="mhead"><h3>${esc(title)}</h3><button class="x">✕</button></div><div class="mbody"></div></div>`);
    const mb = m.querySelector('.mbody')!;
    if (typeof body === 'string') mb.innerHTML = body; else mb.appendChild(body);
    m.querySelector<HTMLElement>('.x')!.onclick = () => this.closeModal();
    this.root.appendChild(m);
    this.modalEl = m;
    this.modalKind = kind;
    return m;
  }

  story(title: string, text: string) {
    const m = this.modal('story', title, `<p class="story">${esc(text)}</p><div class="btns"><button class="ok">В путь</button></div>`);
    m.querySelector<HTMLElement>('.ok')!.onclick = () => this.closeModal();
  }

  dialog(who: string, lines: string[]) {
    let i = 0;
    const m = this.modal('dialog', who, `<p class="line"></p><div class="btns"><button class="next"></button></div>`);
    const show = () => {
      m.querySelector('.line')!.textContent = lines[i];
      m.querySelector('.next')!.textContent = i < lines.length - 1 ? 'Дальше' : 'Закрыть';
    };
    m.querySelector<HTMLElement>('.next')!.onclick = () => { if (++i >= lines.length) this.closeModal(); else show(); };
    show();
  }

  openWorldMap(onChoose: ((loc: LocId) => void) | null, onCancel: () => void) {
    const w = S.world;
    const partner = S.partner();
    const travel = !!onChoose;
    const nodes = WORLD_MAP.map(n => {
      const open = !n.unlockFlag || !!w?.flags[n.unlockFlag];
      const here = n.loc && (n.loc === S.loc || (S.loc === 'house' && n.loc === 'village'));
      const pHere = partner && partner.status !== 'offline' && n.loc && (partner.loc === n.loc || (partner.loc === 'house' && n.loc === 'village'));
      const known = !!n.loc && open;
      return `<button class="node ${known ? 'open' : 'locked'} ${here ? 'here' : ''}" data-loc="${known ? n.loc : ''}" style="left:${n.x}%;top:${n.y}%"
        title="${esc(known ? n.name : n.hint ?? 'Неизвестно')}">
        <i></i><span>${esc(known ? n.name : '???')}</span>${here ? '<em>вы здесь</em>' : ''}${pHere ? '<em class="pt">напарник</em>' : ''}</button>`;
    }).join('');
    const body = h(`<div><div class="worldmap">${nodes}<svg class="roads" viewBox="0 0 100 100" preserveAspectRatio="none">
      <path d="M22 62 L42 40 L62 66 M42 40 L56 16 M62 66 L74 34 L86 58" /></svg></div>
      <p class="sub">${travel ? 'Выберите, куда отправиться.' : 'Чтобы отправиться в путь, выйдите в туман на краю локации.'}</p>
      ${travel ? '<div class="btns"><button class="stay">Остаться здесь</button></div>' : ''}</div>`);
    const m = this.modal('map', 'Карта мира', body, true);
    const cancel = () => { this.closeModal(); onCancel(); };
    m.querySelector<HTMLElement>('.x')!.onclick = cancel;
    m.querySelector<HTMLElement>('.stay')?.addEventListener('click', cancel);
    m.querySelectorAll<HTMLElement>('.node.open').forEach(b => b.addEventListener('click', () => {
      if (!travel) return;
      const loc = b.dataset.loc as LocId;
      if (!loc) return;
      if (loc === S.loc) { cancel(); return; }
      this.closeModal();
      onChoose!(loc);
    }));
    this.hint('travel');
  }

  openCampfire() {
    const raw = S.me?.inventory.meat_raw ?? 0;
    const m = this.modal('campfire', 'Костёр', `
      <p>Тёплый огонь. Можно посидеть, поговорить или пожарить мясо.</p>
      <div class="cook">Сырое мясо: <b>${raw}</b>
        ${raw ? `<input type="number" min="1" max="${raw}" value="${raw}"> <button class="doCook">Жарить</button>` : '<small>Добудьте мясо на охоте</small>'}</div>
      <div class="btns"><button class="sit">Сесть у костра</button></div>`);
    m.querySelector<HTMLElement>('.sit')!.onclick = () => { this.act.emit('sit'); this.closeModal(); };
    m.querySelector<HTMLElement>('.doCook')?.addEventListener('click', () => {
      const n = Number(m.querySelector<HTMLInputElement>('input')!.value);
      this.act.emit('cook', { n });
      this.closeModal();
    });
  }

  openChest(chest: Inventory) {
    this.chestState = chest;
    const list = (inv: Inventory, dir: 'put' | 'take') => {
      const items = (Object.keys(inv) as ItemId[]).filter(k => (inv[k] ?? 0) > 0);
      if (!items.length) return '<p class="empty">пусто</p>';
      return items.map(k => `<div class="item"><span>${ITEMS[k].icon} ${ITEMS[k].name} x${inv[k]}</span>
        <button data-i="${k}" data-d="${dir}" data-n="1">${dir === 'put' ? 'Положить' : 'Взять'} 1</button>
        <button data-i="${k}" data-d="${dir}" data-n="${inv[k]}">все</button></div>`).join('');
    };
    const m = this.modal('chest', 'Общий сундук', `<div class="cols">
      <div><h4>Ваш инвентарь</h4>${list(S.me?.inventory ?? {}, 'put')}</div>
      <div><h4>В сундуке</h4>${list(chest, 'take')}</div></div>`, true);
    m.querySelectorAll<HTMLElement>('[data-i]').forEach(b => b.onclick = () => this.act.emit('chestMove', { item: b.dataset.i, n: Number(b.dataset.n), dir: b.dataset.d }));
  }

  refreshChest(chest?: Inventory) {
    if (this.modalKind === 'chest') this.openChest(chest ?? this.chestState);
    if (this.modalKind === 'inv') this.openInventory();
  }

  openInventory() {
    const me = S.me, pl = S.mine();
    if (!me || !pl) return;
    const eq = me.equipment.length
      ? me.equipment.map(e => {
        const d = EQUIPMENT[e.slot];
        const bonus = [d.atk ? `урон +${Math.round(d.atk * TIER_MULT[e.tier])}` : '', d.def ? `защита +${Math.round(d.def * TIER_MULT[e.tier])}` : ''].filter(Boolean).join(', ');
        return `<div class="item"><span>${d.name} <small>(${TIER_NAMES[e.tier].toLowerCase()}, ${bonus})</small></span>
          <button data-slot="${e.slot}">${e.equipped ? 'Снять' : 'Надеть'}</button></div>`;
      }).join('')
      : '<p class="empty">Снаряжения пока нет. Оно ждёт в сундуке в доме.</p>';
    const items = (Object.keys(me.inventory) as ItemId[]).filter(k => (me.inventory[k] ?? 0) > 0)
      .map(k => `<div class="item"><span>${ITEMS[k].icon} ${ITEMS[k].name}</span><b>x${me.inventory[k]}</b></div>`).join('') || '<p class="empty">пусто</p>';
    const m = this.modal('inv', 'Инвентарь', `
      <div class="stats">${CLASSES[pl.cls].name}, уровень ${pl.level} · здоровье ${pl.hp}/${pl.maxHp} · урон ${me.atk} · защита ${me.def}</div>
      <div class="cols"><div><h4>Снаряжение</h4>${eq}${S.world?.flags.fishing ? '<div class="item"><span>🎣 Удочка <small>(инструмент)</small></span></div>' : ''}</div>
      <div><h4>Вещи</h4>${items}</div></div>`, true);
    m.querySelectorAll<HTMLElement>('[data-slot]').forEach(b => b.onclick = () => this.act.emit('equip', { slot: b.dataset.slot }));
  }

  openSettings() {
    const m = this.modal('settings', 'Настройки', `
      <label>Звуки игры <input class="sv" type="range" min="0" max="1" step="0.05" value="${getSfxVolume()}"></label>
      <label>Голос напарника <input class="vv" type="range" min="0" max="1" step="0.05" value="${localStorage.getItem('twosouls_voicevol') ?? '1'}"></label>
      <p class="sub">Код мира: <b>${esc(S.code)}</b></p>
      <p class="sub">Управление: клик - идти/действовать, WASD - движение, 1/2/3 - способности и еда, E или пробел - действие, I - инвентарь, M - карта, Enter - чат.</p>`);
    m.querySelector<HTMLInputElement>('.sv')!.oninput = (e) => setSfxVolume(Number((e.target as HTMLInputElement).value));
    m.querySelector<HTMLInputElement>('.vv')!.oninput = (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.voice?.setVolume(v);
      this.q<HTMLInputElement>('.pvol').value = String(v);
    };
  }

  confirmExit() {
    const m = this.modal('exit', 'Выйти из игры?', `
      <p>Игра сохраняется только сном в доме. Всё, что сделано после последнего сна, будет потеряно.</p>
      <div class="btns"><button class="stay">Остаться</button><button class="go danger">Выйти</button></div>`);
    m.querySelector<HTMLElement>('.stay')!.onclick = () => this.closeModal();
    m.querySelector<HTMLElement>('.go')!.onclick = () => { this.closeModal(); this.act.leave(); };
  }
}
