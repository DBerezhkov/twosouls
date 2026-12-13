// Интерфейс поверх игры (HTML): портреты, задание, панель способностей, чат, голос, окна.
import { CLASSES, COOK_RECIPES, CROPS, EQUIPMENT, FOOD_ORDER, FORGE_TIERS, ITEMS, MONSTERS, TIER_MULT, TIER_NAMES, TROPHIES, type ItemId, type MonsterKind } from '../../../shared/config.ts';
import { CAVE_FLOOR_COUNT, caveFlag } from '../../../shared/caves.ts';
import { chainAreas, type ChainId } from '../../../shared/regions.ts';
import { LOCATIONS, QUESTS, WORLD_MAP, WORLD_MAP_IMAGES, type LocId } from '../../../shared/content.ts';
import { DEBUG } from './scene.ts';
import type { ChatMsg, Inventory, PlayerPub } from '../../../shared/types.ts';
import { heroPortrait, heroTier } from './heroSprites.ts';
import { S } from './state.ts';
import { CHANNELS, getVolume, setVolume, sfx } from './sound.ts';
import type { Voice } from './voice.ts';
import { createStick, isTouch } from './stick.ts';

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const h = (html: string) => { const d = document.createElement('div'); d.innerHTML = html.trim(); return d.firstElementChild as HTMLElement; };

const HINTS: Record<string, string> = {
  move: isTouch ? 'Ведите пальцем по стику слева внизу, чтобы бежать. Можно и нажать на землю.' : 'Нажмите на землю, чтобы идти. Можно и клавишами WASD.',
  interact: 'Нажмите на кучу мусора: герой подойдёт и уберёт её. Мусор собирается на двоих.',
  repair: 'Нажмите на дом, чтобы построить его. Деревня восстановится вся сразу.',
  chest: 'Войдите в дом (нажмите на дверь) и откройте сундук.',
  equip: 'Снаряжение надето! Посмотреть его можно в инвентаре (клавиша I).',
  sleep: 'Сон в своей кровати сохраняет игру и начинает новый день. Если напарник в игре, ложиться нужно обоим.',
  travel: 'Выйдите в туман за калиткой: откроется карта мира.',
  attack_knight: 'Нажмите на врага, чтобы бить мечом (1). Удар щитом (2) оглушает и отвлекает врага на вас.',
  attack_mage: 'Нажмите на врага: огненный шар (1). Исцеление (2) или клик по портрету/герою лечит.',
  cook: 'Нажмите на горящий костёр, чтобы пожарить мясо. Жареное мясо (3) восстанавливает здоровье.',
  fishing: 'Нажмите «Забросить» (или пробел) и ждите: рыба попадается сама, примерно в половине забросов.',
  downed: 'Вы без сознания. Напарник может подойти и поднять вас.',
  cave: 'Пещера в десять этажей. Лестница вниз открывается, когда этаж пройден. Пройденные этажи можно выбрать на карте мира.',
  boss: 'Хозяин этажа! Красный круг на земле - сюда сейчас ударят: отойдите. Рыцарь держит босса на себе, волшебник лечит.',
  forge: 'Кузнец улучшает снаряжение. Нажмите на него у кузницы.',
  camp: 'Лагерь из трёх участков. Ворота в следующий открываются, когда разбита охрана. Пройденные участки можно выбрать на карте мира.',
  garden: 'Посадите семя, полейте и ложитесь спать: за ночь растение растёт, политое вдвое быстрее. Засохнуть оно не может.',
  web: 'Паутинный щит: меч почти не ранит. Волшебник, сожгите паутину огненным шаром!',
  temple: 'В храме двери открывают загадки на двоих. Если что-то пошло не так, механизм сбрасывается сам: просто начните заново.',
  catacombs: 'Пять секций катакомб. Огненных духов огонь почти не берёт, каменных стражей плохо берёт меч.',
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
  /** Маленький экран (телефон): чат свёрнут, пока его не откроют. */
  private chatOpen = !matchMedia('(max-width: 820px), (max-height: 520px)').matches;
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
        <div class="chat${this.chatOpen ? ' open' : ''}">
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
          <button class="jrn" title="Журнал (J)">📖</button>
          <button class="dev hidden" title="Режим разработчика (F2)">🛠</button>
          <button class="set" title="Настройки">⚙</button>
          <button class="exit" title="Выход">🚪</button>
        </div>
        <div class="bossbar hidden"><b></b><div class="bar"><i></i></div></div>
        <div class="toasts"></div>
        <div class="hint"></div>
        <div class="banner sleepb"></div>
        <div class="downed"><p>Вы без сознания.<br>Напарник может подойти и поднять вас.</p><button>Очнуться дома</button></div>
        <div class="fade"><div></div></div>
      </div>`);
    document.getElementById('ui')!.appendChild(this.root);
    if (isTouch) { createStick(this.root); this.root.classList.add('touch'); }
    this.sleepBanner = this.q('.sleepb');
    this.downedEl = this.q('.downed');
    this.q('.ab1').onclick = () => act.attackNearest();
    this.q('.ab2').onclick = () => act.ability2();
    this.q('.meat').onclick = () => act.eat();
    this.q('.ctx').onclick = () => this.ctxFn?.();
    this.q('.mapbtn').onclick = () => this.openWorldMap(null, () => {});
    this.q('.inv').onclick = () => this.openInventory();
    this.q('.jrn').onclick = () => this.openJournal();
    this.q('.dev').onclick = () => this.openDev();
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
    if ((k === 'f2' || k === '`' || k === 'ё') && S.world?.dev) { e.preventDefault(); this.modalKind === 'dev' ? this.closeModal() : this.openDev(); return; }
    if (k === 'escape') { this.closeModal(); return; }
    if (k === 'enter') { e.preventDefault(); if (!this.chatOpen) this.q('.chathead').click(); this.q<HTMLInputElement>('.chatin').focus(); return; }
    if (this.modalEl && k !== 'i' && k !== 'm' && k !== 'j') return;
    if (k === '1') this.act.attackNearest();
    else if (k === '2') this.act.ability2();
    else if (k === '3') this.act.eat();
    else if (k === 'e' || k === 'у' || k === ' ') { e.preventDefault(); this.ctxFn?.(); }
    else if (k === 'i' || k === 'ш') this.modalKind === 'inv' ? this.closeModal() : this.openInventory();
    else if (k === 'm' || k === 'ь') this.modalKind === 'map' ? this.closeModal() : this.openWorldMap(null, () => {});
    else if (k === 'j' || k === 'о') this.modalKind === 'journal' ? this.closeModal() : this.openJournal();
  };

  // ---------------- периодическое обновление ----------------

  private tick() {
    const mine = S.mine();
    if (!mine) return;
    this.renderParty();
    this.renderHotbar(mine);
    this.renderVoice();
    this.downedEl.classList.toggle('show', mine.pose === 'downed');
    this.q('.dev').classList.toggle('hidden', !S.world?.dev);
    // полоса босса на локации
    const boss = (S.snap?.monsters ?? []).find(m => !m.dead && MONSTERS[m.kind].boss);
    const bb = this.q('.bossbar');
    bb.classList.toggle('hidden', !boss);
    if (boss) {
      bb.querySelector('b')!.textContent = MONSTERS[boss.kind].name;
      bb.querySelector<HTMLElement>('i')!.style.width = `${(100 * boss.hp) / boss.maxHp}%`;
      this.hint('boss');
    }
  }

  private portrait(pl: PlayerPub) {
    return heroPortrait(pl.cls, pl.gender, heroTier(pl.cls, pl.equip), 48);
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
    const inv = S.me?.inventory ?? {};
    const n = FOOD_ORDER.reduce((a, i) => a + (inv[i] ?? 0), 0);
    const first = FOOD_ORDER.find(i => (inv[i] ?? 0) > 0) ?? 'meat_cooked';
    meat.classList.toggle('hidden', !n && !Object.keys(inv).some(k => COOK_RECIPES[k as ItemId]));
    meat.querySelector('.ico')!.textContent = ITEMS[first].icon;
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
      qbox.innerHTML = `<h4>Свободная игра</h4><p>Кузница горит, деревня живёт. Рыбачьте, охотьтесь, улучшайте снаряжение. Продолжение истории следует...</p>`;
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
    const img = WORLD_MAP_IMAGES.find(m => !m.flag || w?.flags[m.flag])!.img;
    // подписи мест уже на картинке: поверх них прозрачные кнопки, под ними отметки «вы здесь» и «напарник»
    const nodes = WORLD_MAP.filter(n => !n.unlockFlag || w?.flags[n.unlockFlag] || w?.test).map(n => {
      const here = n.loc === S.loc || (S.loc === 'house' && n.loc === 'village') || (S.loc === 'edge' && n.loc === 'village');
      const pHere = partner && partner.status !== 'offline' && (partner.loc === n.loc || (partner.loc === 'house' && n.loc === 'village'));
      const tip = `${n.name}${n.lvl ? `, рекомендуемый уровень ${n.lvl}` : ''}${n.loc === 'lake' && w?.flags.lakeFreed ? ', освобождено' : ''}`;
      return `<button class="node open ${here ? 'here' : ''} ${n.label ? 'label' : ''}" data-loc="${n.loc}" style="left:${n.x}%;top:${n.y}%" title="${esc(tip)}">
        ${n.label ? `<span>${esc(n.name)}</span>` : ''}${here ? '<em>вы здесь</em>' : ''}${pHere ? '<em class="pt">напарник</em>' : ''}</button>`;
    }).join('');
    const body = h(`<div><div class="worldmap" style="background-image:url(assets/${img}.jpg)">${nodes}</div>
      <p class="sub">${travel ? 'Выберите, куда отправиться.' : 'Чтобы отправиться в путь, выйдите в туман на краю локации.'}</p>
      ${travel ? '<div class="btns"><button class="stay">Остаться здесь</button></div>' : ''}</div>`);
    const m = this.modal('map', '', body, true);
    m.classList.add('mapmodal');
    const cancel = () => { this.closeModal(); onCancel(); };
    m.querySelector<HTMLElement>('.x')!.onclick = cancel;
    m.querySelector<HTMLElement>('.stay')?.addEventListener('click', cancel);
    m.querySelectorAll<HTMLElement>('.node.open').forEach(b => b.addEventListener('click', () => {
      if (!travel) return;
      const loc = b.dataset.loc as LocId;
      if (!loc) return;
      if (loc === S.loc) { cancel(); return; }
      const chain = loc === 'cave' || loc === 'camp' || loc === 'temple' || loc === 'catacombs' ? loc : null;
      if (chain && (w?.flags[chainAreas(chain)[1].flag] || w?.test)) { this.openFloors(chain, onChoose!, cancel); return; }
      this.closeModal();
      onChoose!(loc);
    }));
    this.hint('travel');
  }

  /** Выбор открытого этажа пещеры или участка лагеря: не нужно проходить всё заново. */
  private openFloors(chain: ChainId, onChoose: (loc: LocId) => void, cancel: () => void) {
    const w = S.world;
    const rows: string[] = [];
    for (const a of chainAreas(chain)) {
      if (!w?.flags[a.flag] && !w?.test) break;
      const l = LOCATIONS[a.id as LocId];
      rows.push(`<button class="floor" data-loc="${a.id}">${esc(l.name.replace(/^(Пещера|Заброшенный лагерь|Заброшенный храм|Катакомбы)\. /, ''))} <small>ур. ${l.lvl ?? '?'}</small></button>`);
    }
    const title = { cave: 'Пещера: какой этаж?', camp: 'Лагерь гоблинов: какой участок?', temple: 'Храм: какой зал?', catacombs: 'Катакомбы: какая секция?' }[chain];
    const m = this.modal('floors', title, `<div class="floors">${rows.join('')}</div><div class="btns"><button class="stay">Остаться здесь</button></div>`);
    m.querySelector<HTMLElement>('.x')!.onclick = cancel;
    m.querySelector<HTMLElement>('.stay')!.onclick = cancel;
    m.querySelectorAll<HTMLElement>('.floor').forEach(b => b.onclick = () => { this.closeModal(); onChoose(b.dataset.loc as LocId); });
    this.hint(chain);
  }

  /** Пустая грядка: что посадить. */
  openGarden(bed: string) {
    const inv = S.me?.inventory ?? {};
    const rows = (Object.keys(CROPS) as (keyof typeof CROPS)[]).map(c => {
      const cr = CROPS[c], n = inv[cr.seed] ?? 0;
      return `<div class="cook">${ITEMS[cr.item].icon} ${cr.name}: семян <b>${n}</b> <small>(созревает за ${cr.stages} ноч., политое быстрее)</small>
        <button data-c="${c}" ${n ? '' : 'disabled'}>Посадить</button></div>`;
    }).join('');
    const m = this.modal('garden', 'Грядка', `<p>Свободная грядка. Что посадим?</p>${rows}`);
    m.querySelectorAll<HTMLElement>('button[data-c]').forEach(b => b.addEventListener('click', () => {
      this.act.emit('plant', { bed, crop: b.dataset.c });
      this.closeModal();
    }));
    this.hint('garden');
  }

  openCampfire() {
    const inv = S.me?.inventory ?? {};
    const raws = (Object.keys(inv) as ItemId[]).filter(k => COOK_RECIPES[k] && (inv[k] ?? 0) > 0);
    const rows = raws.map(k => `<div class="cook">${ITEMS[k].icon} ${ITEMS[k].name}: <b>${inv[k]}</b>
        <input type="number" min="1" max="${inv[k]}" value="${inv[k]}" data-i="${k}"> <button data-i="${k}">Жарить</button></div>`).join('');
    const m = this.modal('campfire', 'Костёр', `
      <p>Тёплый огонь. Можно посидеть, поговорить или приготовить мясо и рыбу.</p>
      ${rows || '<div class="cook"><small>Добудьте мясо на охоте или поймайте рыбу</small></div>'}
      <div class="btns"><button class="sit">Сесть у костра</button></div>`);
    m.querySelector<HTMLElement>('.sit')!.onclick = () => { this.act.emit('sit'); this.closeModal(); };
    m.querySelectorAll<HTMLElement>('button[data-i]').forEach(b => b.addEventListener('click', () => {
      const n = Number(m.querySelector<HTMLInputElement>(`input[data-i="${b.dataset.i}"]`)!.value);
      this.act.emit('cook', { n, item: b.dataset.i });
      this.closeModal();
    }));
  }

  /** Кузница: улучшение предмета до следующей ступени, если кузница её уже умеет. */
  openForge() {
    const me = S.me;
    if (!me) return;
    const w = S.world;
    let max = 0;
    for (const f of FORGE_TIERS) if (w?.flags[f.flag]) max = Math.max(max, f.tier);
    const rows = me.equipment.map(e => {
      const d = EQUIPMENT[e.slot];
      const stat = (t: number) => [d.atk ? `урон +${Math.round(d.atk * TIER_MULT[t])}` : '', d.def ? `защита +${Math.round(d.def * TIER_MULT[t])}` : ''].filter(Boolean).join(', ');
      const can = e.tier < max;
      return `<div class="item"><span>${d.name} <small>(${TIER_NAMES[e.tier].toLowerCase()}, ${stat(e.tier)})</small></span>
        ${can ? `<button data-slot="${e.slot}">Улучшить: ${TIER_NAMES[e.tier + 1].toLowerCase()}, ${stat(e.tier + 1)}</button>` : `<small>${e.tier >= TIER_NAMES.length - 1 ? 'лучше не бывает' : 'нужна кузница посильнее'}</small>`}</div>`;
    }).join('') || '<p class="empty">Снаряжения нет</p>';
    const m = this.modal('forge', 'Кузница', `<p>Кузнец осматривает ваше снаряжение. Работа бесплатная: «Вы меня из клетки вытащили, какие уж тут деньги».</p>${rows}`, true);
    m.querySelectorAll<HTMLElement>('[data-slot]').forEach(b => b.onclick = () => this.act.emit('upgrade', { slot: b.dataset.slot }));
    this.hint('forge');
  }

  /** Журнал: текущее задание, история пары и трофеи. */
  openJournal() {
    const w = S.world;
    if (!w) return;
    const st = w.stats;
    const date = new Date(st.startedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    const opened = WORLD_MAP.filter(n => !n.unlockFlag || w.flags[n.unlockFlag]).length;
    const floors = Array.from({ length: CAVE_FLOOR_COUNT }, (_, i) => i + 1).filter(n => w.flags[caveFlag(n)]).length;
    const act = Math.round((100 * w.questsDone.length) / QUESTS.length);
    const done = w.questsDone.map(id => `<li class="done">${esc(QUESTS.find(q => q.id === id)?.title ?? id)}</li>`).join('');
    const cur = w.quest ? `<li class="cur">${esc(QUESTS.find(q => q.id === w.quest!.id)?.title ?? '')}</li>` : '';
    const trophies = w.trophies.map(id => `<span class="trophy" title="${esc(TROPHIES[id]?.name ?? id)}">${TROPHIES[id]?.icon ?? '?'} ${esc(TROPHIES[id]?.name ?? id)}</span>`).join('') || '<p class="empty">Пока пусто. Трофеи остаются после важных побед.</p>';
    this.modal('journal', 'Журнал приключений', `
      <div class="cols"><div><h4>Наша история</h4><ul class="stats">
        <li>Вместе с ${date}</li><li>Прожито дней: <b>${w.day}</b></li>
        <li>Побеждено врагов: <b>${st.kills}</b></li><li>Побеждено боссов: <b>${st.bosses}</b></li>
        <li>Поймано рыбы: <b>${st.fish}</b></li><li>Приготовлено блюд: <b>${st.cooked}</b></li>
        <li>Собрано овощей: <b>${st.veggies}</b></li><li>Спасено жителей: <b>${st.rescued}</b></li>
        <li>Открыто мест: <b>${opened}</b>, этажей пещеры: <b>${floors}</b></li>
        <li>Первый акт пройден на <b>${act}%</b></li></ul></div>
      <div><h4>Задания</h4><ol class="qlist">${done}${cur}</ol><h4>Трофеи</h4><div class="trophies">${trophies}</div></div></div>`, true);
  }

  /** Режим разработчика: только когда сервер запущен с DEV_MODE=1. */
  openDev() {
    if (!S.world?.dev) return;
    const dev = (cmd: string, arg?: string | number) => this.act.emit('dev', { cmd, arg });
    const locs = (Object.keys(LOCATIONS) as LocId[]).map(l => `<option value="${l}">${esc(LOCATIONS[l].name)}</option>`).join('');
    const mons = (Object.keys(MONSTERS) as MonsterKind[]).map(k => `<option value="${k}">${esc(MONSTERS[k].name)}</option>`).join('');
    const m = this.modal('dev', 'Режим разработчика', `
      <div class="devp">
        <label>Локация <select class="loc">${locs}</select> <button data-c="tp">Телепорт</button></label>
        <label>Уровень <input class="lvl" type="number" min="1" max="20" value="${S.mine()?.level ?? 1}"> <button data-c="level">Задать</button>
          <button data-c="xp" data-a="100">+100 опыта</button> <button data-c="heal">Вылечить</button></label>
        <label>Снаряжение <button data-c="gear" data-a="0">обычное</button><button data-c="gear" data-a="1">улучшенное</button><button data-c="gear" data-a="2">адское</button></label>
        <label>Монстр <select class="mon">${mons}</select> <button data-c="spawn">Создать рядом</button> <button data-c="killAll">Убить всех здесь</button></label>
        <label>Задание <button data-c="questStep">Выполнить шаг</button> <button data-c="unlockAll">Открыть все места</button> <button data-c="newDay">Новый день</button> <button data-c="puzzleReset">Сброс загадок храма</button></label>
        <label>Деревня <button data-c="village" data-a="ruined">разрушенная</button><button data-c="village" data-a="restored">целая</button><button data-c="village" data-a="smith">с кузницей</button></label>
        <label>Флаг <input class="flag" placeholder="smithFreed или smithFreed=0"> <button data-c="flag">Поставить</button></label>
        <label>Показать <span class="dbg"></span></label>
        <label><button data-c="save">Сохранить</button> <button data-c="resetWorld" class="danger">Сбросить мир к началу</button></label>
      </div>`, true);
    const val = (sel: string) => m.querySelector<HTMLInputElement>(sel)!.value;
    m.querySelectorAll<HTMLElement>('[data-c]').forEach(b => b.onclick = () => {
      const c = b.dataset.c!;
      const arg = b.dataset.a ?? (c === 'tp' ? val('.loc') : c === 'level' ? val('.lvl') : c === 'spawn' ? val('.mon') : c === 'flag' ? val('.flag') : undefined);
      dev(c, arg);
    });
    const dbg = m.querySelector('.dbg')!;
    const names: Record<keyof typeof DEBUG, string> = { collisions: 'коллизии', spawns: 'зоны монстров', coords: 'координаты', objects: 'точки взаимодействия' };
    for (const k of Object.keys(DEBUG) as (keyof typeof DEBUG)[]) {
      const lb = h(`<span><input type="checkbox" ${DEBUG[k] ? 'checked' : ''}> ${names[k]} </span>`);
      lb.querySelector('input')!.onchange = e => { DEBUG[k] = (e.target as HTMLInputElement).checked; };
      dbg.appendChild(lb);
    }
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

  refreshForge() { if (this.modalKind === 'forge') this.openForge(); }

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
    const partner = S.partner();
    const near = !!partner && partner.status === 'online' && partner.loc === pl.loc && Math.hypot(partner.x - pl.x, partner.y - pl.y) < 160;
    const items = (Object.keys(me.inventory) as ItemId[]).filter(k => (me.inventory[k] ?? 0) > 0)
      .map(k => `<div class="item"><span>${ITEMS[k].icon} ${ITEMS[k].name}</span><b>x${me.inventory[k]}</b>
        ${near ? `<button data-give="${k}" title="Передать напарнику">→ 1</button>` : ''}</div>`).join('') || '<p class="empty">пусто</p>';
    const m = this.modal('inv', 'Инвентарь', `
      <div class="stats">${CLASSES[pl.cls].name}, уровень ${pl.level} · здоровье ${pl.hp}/${pl.maxHp} · урон ${me.atk} · защита ${me.def}</div>
      <div class="cols"><div><h4>Снаряжение</h4>${eq}${S.world?.flags.fishing ? '<div class="item"><span>🎣 Удочка <small>(инструмент)</small></span></div>' : ''}</div>
      <div><h4>Вещи</h4>${items}</div></div>`, true);
    m.querySelectorAll<HTMLElement>('[data-slot]').forEach(b => b.onclick = () => this.act.emit('equip', { slot: b.dataset.slot }));
    m.querySelectorAll<HTMLElement>('[data-give]').forEach(b => b.onclick = () => this.act.emit('give', { item: b.dataset.give, n: 1 }));
    if (!near && partner?.status === 'online') m.querySelector('.mbody')!.appendChild(h('<p class="sub">Встаньте рядом с напарником, чтобы передать еду или вещи.</p>'));
  }

  openSettings() {
    const m = this.modal('settings', 'Настройки', `
      ${CHANNELS.map(c => `<label>${c.name} <input data-ch="${c.id}" type="range" min="0" max="1" step="0.05" value="${getVolume(c.id)}"></label>`).join('')}
      <label>Голос напарника <input class="vv" type="range" min="0" max="1" step="0.05" value="${localStorage.getItem('twosouls_voicevol') ?? '1'}"></label>
      <p class="sub">Код мира: <b>${esc(S.code)}</b></p>
      <p class="sub">Управление: клик - идти/действовать, WASD - движение, 1/2/3 - способности и еда, E или пробел - действие, I - инвентарь, M - карта, J - журнал, Enter - чат.</p>`);
    m.querySelectorAll<HTMLInputElement>('[data-ch]').forEach(inp => inp.oninput = () => setVolume(inp.dataset.ch as never, Number(inp.value)));
    m.querySelector<HTMLInputElement>('.vv')!.oninput = (e) => {
      const v = Number((e.target as HTMLInputElement).value);
      this.voice?.setVolume(v);
      this.q<HTMLInputElement>('.pvol').value = String(v);
    };
  }

  confirmExit() {
    const m = this.modal('exit', 'Выйти из игры?', `
      <p>Прогресс сохранится. Ваш герой уйдёт домой и ляжет спать, пока вы не вернётесь.</p>
      <div class="btns"><button class="stay">Остаться</button><button class="go danger">Выйти</button></div>`);
    m.querySelector<HTMLElement>('.stay')!.onclick = () => this.closeModal();
    m.querySelector<HTMLElement>('.go')!.onclick = () => { this.closeModal(); this.act.leave(); };
  }
}
