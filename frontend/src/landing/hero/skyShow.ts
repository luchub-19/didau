// Sự kiện bầu trời hero (mock bầu trời v3): sao băng, đoàn Starlink, máy bay + vệt khói, Falcon 9, xe tuần lộc
// ông già Noel (mùa Noel) và tuyết. Phần imperative, không React: Hero tạo một lần khi mount, huỷ khi unmount.
//
// LUẬT HIỆU NĂNG (máy yếu): mọi chuyển động là WAAPI transform/opacity trên phần tử nhỏ (compositor); chỉ thân Falcon
// đổi transform bằng rAF trong ~10 s. Một sự kiện "lớn" một lúc (sao băng chen được). Hero khuất / tab ẩn ⇒ không
// phát sự kiện, tuyết dừng, Falcon huỷ. Mức static: không sự kiện, không tuyết. Mức lite: thưa hơn, ít hạt hơn.
import type { MotionTier } from '../../motion/useMotionTier';
import { FALCON_SVG, PLANE_SVG, SLEIGH_SVG, giftSvg } from './skyArt';
import { lcg } from './svgString';

export type Sky = 'day' | 'night';

export interface SkyShowEls {
  hero: HTMLElement;
  /** Lớp chỉ-đêm (mờ theo sao khi trời rạng): sao băng, Starlink. */
  fxNight: HTMLElement;
  /** Lớp chỉ-ngày: máy bay. */
  fxDay: HTMLElement;
  /** Lớp cả ngày lẫn đêm: Falcon 9. */
  fxAll: HTMLElement;
  /** Lớp trước mây: xe tuần lộc. */
  fxTop: HTMLElement;
  snow: HTMLElement;
}

export interface SkyShowState {
  sky: Sky;
  tier: MotionTier;
  xmas: boolean;
}

export interface SkyShow {
  /** Trời đổi (màn chuyển vừa bắt đầu): sự kiện chờ màn chuyển xong mới phát tiếp. */
  setSky(sky: Sky): void;
  setTier(tier: MotionTier): void;
  setXmas(on: boolean): void;
  /** Chỉ dùng thử/QA: phát ngay một sự kiện. */
  fire(kind: SkyEventKind): void;
  destroy(): void;
}

export type SkyEventKind = 'meteor' | 'starlink' | 'plane' | 'falcon' | 'santa';

const R = Math.random;

const div = (cls: string, parent: HTMLElement, html?: string): HTMLDivElement => {
  const d = document.createElement('div');
  d.className = cls;
  if (html) d.innerHTML = html;
  parent.appendChild(d);
  return d;
};

/** Thời lượng chuyển ngày/đêm (ms) đọc từ --sky-t của trang (static: ngắn hơn). */
function skyMs(hero: HTMLElement): number {
  const v = parseFloat(getComputedStyle(hero).getPropertyValue('--sky-t'));
  return Number.isFinite(v) && v > 0 ? v : 2000;
}

export function createSkyShow(els: SkyShowEls, init: SkyShowState): SkyShow {
  const { hero, fxNight, fxDay, fxAll, fxTop, snow } = els;
  let { sky, tier, xmas } = init;
  let heroVisible = true;
  let bigBusy = false;
  let firstSanta = true;
  let lastFlip = -1e9;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let dead = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const intervals = new Set<ReturnType<typeof setInterval>>();
  const flakes: Animation[] = [];

  const W = () => hero.clientWidth;
  const H = () => hero.clientHeight;
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timers.delete(id);
      if (!dead) fn();
    }, ms);
    timers.add(id);
  };
  const active = () => heroVisible && !document.hidden && tier !== 'static';
  const settled = () => performance.now() - lastFlip > skyMs(hero) + 300;
  const done = (a: Animation, node: HTMLElement, big = false) => {
    a.onfinish = () => {
      node.remove();
      if (big) bigBusy = false;
    };
  };

  function meteor() {
    const m = div('hero-meteor', fxNight, '<i></i>');
    const sx = W() * (0.25 + R() * 0.7);
    const sy = H() * (0.04 + R() * 0.3);
    const len = 320 + R() * 200;
    done(
      m.animate(
        [
          { transform: `translate(${sx}px,${sy}px)`, opacity: 0 },
          { opacity: 1, offset: 0.15 },
          { opacity: 1, offset: 0.6 },
          { transform: `translate(${sx - len * 0.819}px,${sy + len * 0.574}px)`, opacity: 0 },
        ],
        { duration: 900 + R() * 500, easing: 'cubic-bezier(.25,.6,.35,1)' },
      ),
      m,
    );
  }

  // Starlink: chuỗi chấm đều nhau; mặt nạ cố định trên bầu trời làm từng chấm tắt khi vào bóng Trái Đất
  function starlink() {
    bigBusy = true;
    const n = tier === 'lite' ? 18 : 26;
    const gap = 22;
    const len = n * gap;
    const wBox = W() * 1.1;
    const box = div('hero-train-box', fxNight);
    box.style.width = `${wBox}px`;
    box.style.transform = `translate(${-W() * 0.05}px, ${H() * (0.08 + R() * 0.2)}px) rotate(${6 + R() * 14}deg)`;
    const tr = div('hero-train', box);
    tr.style.width = `${len}px`;
    for (let i = 0; i < n; i++) {
      const s = document.createElement('span');
      s.style.left = `${i * gap + (R() * 3 - 1.5)}px`;
      tr.appendChild(s);
    }
    done(tr.animate([{ transform: `translateX(${-len}px)` }, { transform: `translateX(${wBox}px)` }], { duration: 17000, easing: 'linear' }), box, true);
  }

  // Máy bay chở khách + 2 vệt khói từ 2 động cơ
  function plane() {
    bigBusy = true;
    const ltr = R() < 0.7;
    const dist = W() + 300;
    const ang = -(2 + R() * 5);
    const dur = 15000 + R() * 6000;
    const f = div('hero-flight', fxDay);
    f.style.top = `${H() * (0.07 + R() * 0.14)}px`;
    f.style.left = ltr ? '-150px' : `${W() + 150}px`;
    f.style.transform = `rotate(${ltr ? ang : -ang}deg) scaleX(${ltr ? 1 : -1})`;
    f.innerHTML = `<div class="hero-trail" style="top:-6px;width:${dist}px"></div><div class="hero-trail" style="top:-2px;width:${dist}px;opacity:.8"></div>${PLANE_SVG}`;
    f.querySelector('.hero-plane')?.animate([{ transform: 'translateX(0)' }, { transform: `translateX(${dist}px)` }], { duration: dur, easing: 'linear' });
    let last: Animation | null = null;
    f.querySelectorAll<HTMLElement>('.hero-trail').forEach((t) => {
      t.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: dur, easing: 'linear', fill: 'forwards' });
      last = t.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 6000, delay: dur * 0.55, fill: 'forwards' });
    });
    if (last) done(last, f, true);
    else bigBusy = false;
  }

  // Falcon 9: một transform/khung cho thân tên lửa (rAF, ~10 s), khói = hạt opacity/transform (compositor)
  function falcon() {
    bigBusy = true;
    const night = sky === 'night';
    const lite = tier === 'lite';
    const w = W();
    const h = H();
    // Màn rộng: bay lên ở khe giữa cột chữ và cửa sổ app, không đè tiêu đề
    const x0 = window.innerWidth > 960 ? w * 0.435 : w * (0.12 + R() * 0.7);
    const y0 = h - 150;
    const x1 = x0 + w * 0.05;
    const y1 = -160;
    const T = 10000;
    const rocket = div('hero-falcon', fxAll, `<div class="hero-flame"></div>${FALCON_SVG}`);
    if (night) {
      const gg = div('hero-glow-ground', fxAll);
      gg.animate(
        [
          { transform: `translate(${x0 - 180}px,${y0 - 60}px) scale(.6)`, opacity: 0 },
          { opacity: 0.95, offset: 0.2 },
          { transform: `translate(${x0 - 180}px,${y0 - 60}px) scale(1)`, opacity: 0 },
        ],
        { duration: 4200, easing: 'ease-out' },
      ).onfinish = () => gg.remove();
    }
    const pos = (u: number) => {
      const s = Math.pow(u, 1.7);
      return { x: x0 + (x1 - x0) * Math.pow(s, 2.2), y: y0 + (y1 - y0) * s, s };
    };
    const t0 = performance.now();
    let lastPuff = 0;
    let puffN = 0;
    const end = () => {
      rocket.remove();
      bigBusy = false;
    };
    const step = (now: number) => {
      if (dead) return;
      if (!heroVisible || document.hidden) return end();
      const u = Math.min((now - t0) / T, 1);
      const p = pos(u);
      const q = pos(Math.min(u + 0.01, 1));
      const tilt = Math.atan2(q.x - p.x, p.y - q.y) * 57.3;
      rocket.style.transform = `translate(${p.x - 7}px,${p.y - 105}px) rotate(${tilt}deg) scale(${1 - 0.5 * p.s})`;
      if (now - lastPuff > (lite ? 120 : 60) && u < 0.97) {
        lastPuff = now;
        puffN++;
        const kind = night ? (puffN % 3 === 0 ? 'smoke' : 'hot') : 'day';
        const life = kind === 'hot' ? 1300 : kind === 'smoke' ? 5000 : 4500;
        const grow = kind === 'hot' ? 1.6 : 3.6 + p.s * 3;
        const pf = div(`hero-puff ${kind}`, fxAll);
        const dx = (R() - 0.5) * 14;
        const sc = 1 - 0.5 * p.s;
        pf.animate(
          [
            { transform: `translate(${p.x - 9}px,${p.y - 9}px) scale(${0.6 * sc})`, opacity: 0.95 },
            { transform: `translate(${p.x - 9 + dx}px,${p.y - 9 + 10}px) scale(${grow * sc})`, opacity: 0 },
          ],
          { duration: life, easing: 'cubic-bezier(.2,.7,.4,1)' },
        ).onfinish = () => pf.remove();
      }
      if (u < 1) requestAnimationFrame(step);
      else end();
    };
    requestAnimationFrame(step);
  }

  // Ông già Noel: bay ngay dưới thanh đỉnh, trên tiêu đề, trước mây; bụi sao lấp lánh + thả 2 hộp quà dù
  function santa() {
    bigBusy = true;
    const w = W();
    const h = H();
    const dur = 17000;
    const y0 = 48 + R() * 22;
    const x0 = -320;
    const x1 = w + 40;
    const s = div('hero-sleigh', fxTop, `<div class="hero-sleigh-bob">${SLEIGH_SVG}</div>`);
    const ys = [y0, y0 - 46, y0 + 6];
    const a = s.animate(
      [
        { transform: `translate(${x0}px,${ys[0]}px)` },
        { transform: `translate(${(x0 + x1) / 2}px,${ys[1]}px)` },
        { transform: `translate(${x1}px,${ys[2]}px)` },
      ],
      { duration: dur, easing: 'linear' },
    );
    const t0 = performance.now();
    const at = (u: number) => ({ x: x0 + (x1 - x0) * u, y: u < 0.5 ? ys[0] + (ys[1] - ys[0]) * u * 2 : ys[1] + (ys[2] - ys[1]) * (u - 0.5) * 2 });
    const iv = setInterval(
      () => {
        if (!heroVisible || document.hidden) return;
        const u = (performance.now() - t0) / dur;
        if (u > 1) return;
        const p = at(u);
        const sp = div('hero-spark', fxTop);
        sp.animate(
          [
            { transform: `translate(${p.x + 4 + R() * 10}px,${p.y + 62 + R() * 8}px) scale(1)`, opacity: 1 },
            { transform: `translate(${p.x - 20 + R() * 10}px,${p.y + 92 + R() * 14}px) scale(.2)`, opacity: 0 },
          ],
          { duration: 1400, easing: 'ease-out' },
        ).onfinish = () => sp.remove();
      },
      tier === 'lite' ? 220 : 110,
    );
    intervals.add(iv);
    [0.38, 0.62].forEach((u, k) =>
      later(() => {
        if (!heroVisible) return;
        const p = at(u);
        const g = div('hero-gift', fxTop, giftSvg(k ? '#3A86FF' : '#2A9D8F'));
        g.animate(
          [
            { transform: `translate(${p.x + 30}px,${p.y + 40}px) rotate(0deg)`, opacity: 1 },
            { opacity: 1, offset: 0.75 },
            { transform: `translate(${p.x + 90}px,${h - 190}px) rotate(${k ? -25 : 25}deg)`, opacity: 0 },
          ],
          { duration: 4200, easing: 'cubic-bezier(.3,.1,.6,1)' },
        ).onfinish = () => g.remove();
      }, dur * u),
    );
    a.onfinish = () => {
      clearInterval(iv);
      intervals.delete(iv);
      s.remove();
      bigBusy = false;
    };
  }

  const EVENTS: Record<SkyEventKind, () => void> = { meteor, starlink, plane, falcon, santa };

  // Lịch: chỉ một sự kiện "lớn" một lúc; sao băng chen được; mùa Noel lần đầu luôn là ông già Noel
  function fire() {
    if (firstSanta && xmas && !bigBusy) {
      firstSanta = false;
      santa();
      return;
    }
    let pool: [() => void, number][] =
      sky === 'night'
        ? [[meteor, 6], [starlink, 2], [falcon, 1.4]]
        : [[plane, 4], [falcon, 1.4]];
    if (xmas) pool.push([santa, 3]);
    if (bigBusy) pool = pool.filter(([f]) => f === meteor);
    if (!pool.length) return;
    let r = R() * pool.reduce((s, [, w]) => s + w, 0);
    for (const [f, w] of pool) {
      if ((r -= w) < 0) {
        f();
        if (f === meteor && R() < 0.15) later(meteor, 350);
        return;
      }
    }
  }

  function schedule(first: boolean) {
    if (timer) clearTimeout(timer);
    timer = undefined;
    if (dead || tier === 'static') return;
    const gap = first
      ? skyMs(hero) + 2500
      : (sky === 'night' ? 6000 + R() * 8000 : 11000 + R() * 9000) * (tier === 'lite' ? 1.5 : 1);
    timer = setTimeout(() => {
      if (active() && settled()) fire();
      schedule(false);
    }, gap);
  }

  /* Tuyết: bông nhỏ, mỗi bông một animation transform (compositor). KHÔNG dùng lớp tuyết to cả màn hình:
     đo trên máy yếu, 3 lớp full-màn trượt liên tục kéo 60 → 35 fps; bông nhỏ thì chi phí theo diện tích bông. */
  function buildSnow() {
    flakes.forEach((a) => a.cancel());
    flakes.length = 0;
    snow.textContent = '';
    if (!xmas || tier === 'static') return;
    const n = tier === 'lite' || window.innerWidth < 700 ? 24 : 40;
    const w = snow.clientWidth || window.innerWidth;
    const h = snow.clientHeight || window.innerHeight;
    const r = lcg(5);
    for (let i = 0; i < n; i++) {
      const f = div('hero-flake', snow);
      const size = 2 + r() * 3.2;
      const x = r() * w;
      const sway = (r() - 0.5) * 70;
      const dur = 9000 + (1 - size / 5.2) * 9000 + r() * 3000;
      f.style.width = f.style.height = `${size.toFixed(1)}px`;
      f.style.opacity = (0.55 + r() * 0.4).toFixed(2);
      const a = f.animate(
        [
          { transform: `translate(${x}px, -12px)` },
          { transform: `translate(${x + sway}px, ${h * 0.33}px)` },
          { transform: `translate(${x - sway * 0.6}px, ${h * 0.66}px)` },
          { transform: `translate(${x + sway * 0.4}px, ${h + 12}px)` },
        ],
        { duration: dur, delay: -r() * dur, iterations: Infinity, easing: 'linear' },
      );
      if (!heroVisible || document.hidden) a.pause();
      flakes.push(a);
    }
  }

  const syncPlay = () => {
    const run = heroVisible && !document.hidden;
    hero.toggleAttribute('data-paused', !heroVisible);
    flakes.forEach((a) => (run ? a.play() : a.pause()));
  };
  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([e]) => {
          heroVisible = e.isIntersecting;
          syncPlay();
        })
      : null;
  io?.observe(hero);
  document.addEventListener('visibilitychange', syncPlay);
  let resizeT: ReturnType<typeof setTimeout> | undefined;
  const onResize = () => {
    if (resizeT) clearTimeout(resizeT);
    resizeT = setTimeout(buildSnow, 300);
  };
  window.addEventListener('resize', onResize);

  buildSnow();
  schedule(true);

  return {
    setSky(next) {
      if (next === sky) return;
      sky = next;
      lastFlip = performance.now();
      schedule(true);
    },
    setTier(next) {
      if (next === tier) return;
      tier = next;
      buildSnow();
      schedule(false);
    },
    setXmas(on) {
      if (on === xmas) return;
      xmas = on;
      buildSnow();
    },
    fire(kind) {
      EVENTS[kind]();
    },
    destroy() {
      dead = true;
      if (timer) clearTimeout(timer);
      if (resizeT) clearTimeout(resizeT);
      timers.forEach(clearTimeout);
      intervals.forEach(clearInterval);
      io?.disconnect();
      document.removeEventListener('visibilitychange', syncPlay);
      window.removeEventListener('resize', onResize);
      flakes.forEach((a) => a.cancel());
      for (const box of [fxNight, fxDay, fxAll, fxTop, snow]) box.textContent = '';
    },
  };
}
