// Простой «художник»: одна и та же отрисовка работает и в Phaser.Graphics, и в canvas (превью в лобби).
import Phaser from 'phaser';

export interface Painter {
  rect(x: number, y: number, w: number, h: number, c: number, a?: number): void;
  circle(x: number, y: number, r: number, c: number, a?: number): void;
  ellipse(x: number, y: number, w: number, h: number, c: number, a?: number): void;
  poly(pts: number[], c: number, a?: number): void;
  line(x1: number, y1: number, x2: number, y2: number, w: number, c: number, a?: number): void;
}

export class GfxPainter implements Painter {
  constructor(public g: Phaser.GameObjects.Graphics) {}
  rect(x: number, y: number, w: number, h: number, c: number, a = 1) { this.g.fillStyle(c, a).fillRect(x, y, w, h); }
  circle(x: number, y: number, r: number, c: number, a = 1) { this.g.fillStyle(c, a).fillCircle(x, y, r); }
  ellipse(x: number, y: number, w: number, h: number, c: number, a = 1) { this.g.fillStyle(c, a).fillEllipse(x, y, w, h); }
  poly(pts: number[], c: number, a = 1) {
    const v: Phaser.Types.Math.Vector2Like[] = [];
    for (let i = 0; i < pts.length; i += 2) v.push({ x: pts[i], y: pts[i + 1] });
    this.g.fillStyle(c, a).fillPoints(v, true);
  }
  line(x1: number, y1: number, x2: number, y2: number, w: number, c: number, a = 1) {
    this.g.lineStyle(w, c, a).lineBetween(x1, y1, x2, y2);
  }
}

const css = (c: number, a: number) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;

export class CanvasPainter implements Painter {
  constructor(public ctx: CanvasRenderingContext2D) {}
  rect(x: number, y: number, w: number, h: number, c: number, a = 1) { this.ctx.fillStyle = css(c, a); this.ctx.fillRect(x, y, w, h); }
  circle(x: number, y: number, r: number, c: number, a = 1) {
    this.ctx.fillStyle = css(c, a); this.ctx.beginPath(); this.ctx.arc(x, y, r, 0, Math.PI * 2); this.ctx.fill();
  }
  ellipse(x: number, y: number, w: number, h: number, c: number, a = 1) {
    this.ctx.fillStyle = css(c, a); this.ctx.beginPath(); this.ctx.ellipse(x, y, w / 2, h / 2, 0, 0, Math.PI * 2); this.ctx.fill();
  }
  poly(pts: number[], c: number, a = 1) {
    this.ctx.fillStyle = css(c, a); this.ctx.beginPath();
    this.ctx.moveTo(pts[0], pts[1]);
    for (let i = 2; i < pts.length; i += 2) this.ctx.lineTo(pts[i], pts[i + 1]);
    this.ctx.closePath(); this.ctx.fill();
  }
  line(x1: number, y1: number, x2: number, y2: number, w: number, c: number, a = 1) {
    this.ctx.strokeStyle = css(c, a); this.ctx.lineWidth = w; this.ctx.beginPath();
    this.ctx.moveTo(x1, y1); this.ctx.lineTo(x2, y2); this.ctx.stroke();
  }
}

/** Детерминированный псевдослучайный генератор по координатам (для травы и т.п.). */
export function hash(x: number, y: number, s = 0): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
