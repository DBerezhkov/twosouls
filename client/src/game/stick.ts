// Стик для телефона и планшета: держите палец на круге и ведите в сторону - герой бежит туда.
// Сцена читает stick.x / stick.y (направление, длина 1) так же, как клавиши WASD.

export const stick = { x: 0, y: 0 };

/** Телефон или планшет (палец - основной ввод; ноутбук с сенсорным экраном сюда не входит). */
export const isTouch = matchMedia('(pointer: coarse)').matches;

const DEAD = 0.2; // мёртвая зона в долях радиуса: лёгкое касание не сдвигает героя

export function createStick(parent: HTMLElement) {
  const base = document.createElement('div');
  base.className = 'stick';
  const knob = document.createElement('i');
  base.appendChild(knob);
  parent.appendChild(base);
  let id: number | null = null;
  const move = (e: PointerEvent) => {
    const r = base.getBoundingClientRect(), R = r.width / 2;
    let dx = (e.clientX - r.left - R) / R, dy = (e.clientY - r.top - R) / R;
    const l = Math.hypot(dx, dy);
    if (l > 1) { dx /= l; dy /= l; }
    knob.style.transform = `translate(${dx * R * 0.6}px, ${dy * R * 0.6}px)`;
    if (l < DEAD) { stick.x = 0; stick.y = 0; return; }
    stick.x = dx / Math.min(1, l); stick.y = dy / Math.min(1, l);
  };
  const end = (e: PointerEvent) => {
    if (e.pointerId !== id) return;
    id = null; stick.x = 0; stick.y = 0;
    knob.style.transform = '';
    base.classList.remove('on');
  };
  base.addEventListener('pointerdown', e => {
    e.preventDefault();
    id = e.pointerId;
    base.setPointerCapture(id);
    base.classList.add('on');
    move(e);
  });
  base.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);
  // свернули вкладку или окно: отпускаем стик, чтобы герой не бежал сам
  window.addEventListener('blur', () => { id = null; stick.x = 0; stick.y = 0; knob.style.transform = ''; base.classList.remove('on'); });
}
