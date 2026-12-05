// Màn chuyển ngày/đêm của những lớp KHÔNG đi một chiều (2026-12-05): trăng/mặt trời đi theo cung rồi lặn sau mái nhà,
// ráng hồng của trời và mặt phố sáng lên rồi tắt. Các lớp còn lại (nền trời, phố đêm, mây, sao…) chỉ là transition
// opacity/transform trong hero.css theo data-sky.
//
// Vì sao không dùng biến CSS --day như bản đầu: Firefox chạy animation biến tuỳ biến trên luồng chính, mỗi khung tính
// lại style + raster lại lớp ⇒ trăng nhảy cóc (đo 4–6 fps). Ở đây mọi thứ là Web Animations trên transform/opacity,
// trình duyệt đẩy hẳn sang compositor. Keyframes lấy mẫu dày từ đúng công thức cũ nên quỹ đạo giữ nguyên.
//
// Trạng thái cuối do CSS giữ (data-sky); animation chỉ chạy đè trong lúc chuyển (fill 'none'), xong thì nhả.
// Bấm đổi lại khi màn chuyển trước chưa xong: đảo chiều các animation đang chạy ⇒ thiên thể quay lại đúng đường vừa đi.
import type { Sky } from './skyShow';

export interface SkyMotionEls {
  moon: HTMLElement;
  sun: HTMLElement;
  /** Lớp cam phủ lên mặt trời khi sát chân trời. */
  sunLow: HTMLElement;
  skyDawn: HTMLElement;
  streetDawn: HTMLElement;
}

export interface SkyMotion {
  /** Trời đổi sang `sky` (gọi trong layout effect, cùng khung với thuộc tính data-sky). */
  go(sky: Sky, ms: number, still: boolean): void;
  destroy(): void;
}

/** Đường cong `--sky-ease` (landing.css): cubic-bezier(0.55, 0, 0.3, 1). */
export function skyEase(t: number): number {
  const [x1, y1, x2, y2] = [0.55, 0, 0.3, 1];
  const bx = (u: number) => 3 * x1 * u * (1 - u) ** 2 + 3 * x2 * u * u * (1 - u) + u ** 3;
  const by = (u: number) => 3 * y1 * u * (1 - u) ** 2 + 3 * y2 * u * u * (1 - u) + u ** 3;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (bx(mid) < t) lo = mid;
    else hi = mid;
  }
  return by((lo + hi) / 2);
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const STEPS = 28;

/** Thời điểm (0–1) trời qua nửa chừng: thêm làm một keyframe để đỉnh ráng hồng không rơi giữa hai mẫu. */
const T_HALF = (() => {
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (skyEase(mid) < 0.5) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
})();
const TIMES = [...Array.from({ length: STEPS + 1 }, (_, i) => i / STEPS), T_HALF].sort((a, b) => a - b);

/** Tư thế thiên thể khi đã khuất `hide` (0 = trên trời, 1 = lặn hẳn), trôi về phía `side`. */
export function bodyPose(hide: number, side: number, hx: number, hy: number, still: boolean): Keyframe {
  if (still) return { transform: 'none', opacity: 1 - hide };
  const x = side * hx * hide;
  const y = hy * hide * hide;
  return { transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`, opacity: 1 - clamp01((hide - 0.85) * 6.7) };
}

/**
 * Keyframes của từng lớp cho màn chuyển sang `to`. --day(t) đi theo skyEase; trăng khuất khi --day ≥ 0,55, mặt trời
 * khi --day ≤ 0,4. Mọi thứ đi trái → phải: sang ngày trăng lặn phải, mặt trời mọc từ trái; sang đêm ngược lại.
 */
export function skyKeyframes(to: Sky, geo: { hx: number; hy: number }, still: boolean) {
  const side = to === 'day' ? 1 : -1;
  const moon: Keyframe[] = [];
  const sun: Keyframe[] = [];
  const sunLow: Keyframe[] = [];
  const skyDawn: Keyframe[] = [];
  const streetDawn: Keyframe[] = [];
  for (const t of TIMES) {
    const e = skyEase(t);
    const day = to === 'day' ? e : 1 - e;
    const bump = Math.min(day, 1 - day) * 2;
    moon.push({ ...bodyPose(clamp01(day / 0.55), side, geo.hx, geo.hy, still), offset: t });
    const sunHide = clamp01((1 - day) / 0.6);
    sun.push({ ...bodyPose(sunHide, -side, geo.hx, geo.hy, still), offset: t });
    sunLow.push({ opacity: still ? 0 : sunHide, offset: t });
    skyDawn.push({ opacity: bump * 0.95, offset: t });
    streetDawn.push({ opacity: bump * 0.5, offset: t });
  }
  return { moon, sun, sunLow, skyDawn, streetDawn };
}

const px = (el: HTMLElement, name: string, fallback: number) => {
  if (typeof getComputedStyle !== 'function') return fallback;
  const v = parseFloat(getComputedStyle(el).getPropertyValue(name));
  return Number.isFinite(v) ? v : fallback;
};

export function createSkyMotion(els: SkyMotionEls): SkyMotion {
  let running: Animation[] = [];
  let target: Sky | null = null;

  const alive = () => running.some((a) => a.playState === 'running');

  return {
    go(sky, ms, still) {
      if (sky === target && alive()) return;
      // Đang chuyển dở mà đổi lại: đảo chiều, không dựng animation mới (tránh nhảy cóc)
      if (target !== null && sky !== target && alive()) {
        target = sky;
        running.forEach((a) => a.reverse());
        return;
      }
      running.forEach((a) => a.cancel());
      target = sky;
      if (typeof els.moon.animate !== 'function') return;
      const geo = { hx: px(els.moon, '--hx', 150), hy: px(els.moon, '--hy', 470) };
      const k = skyKeyframes(sky, geo, still);
      const opt: KeyframeAnimationOptions = { duration: ms, easing: 'linear', fill: 'none' };
      running = [
        els.moon.animate(k.moon, opt),
        els.sun.animate(k.sun, opt),
        els.sunLow.animate(k.sunLow, opt),
        els.skyDawn.animate(k.skyDawn, opt),
        els.streetDawn.animate(k.streetDawn, opt),
      ];
    },
    destroy() {
      running.forEach((a) => a.cancel());
      running = [];
    },
  };
}

/**
 * Đo fps trung bình (số khung rAF / thời gian) trong `ms` rồi gọi `done(fps)`. Trung bình chứ không trung vị: Firefox
 * raster bằng CPU (không có WebRender phần cứng) chạy rAF đều 16 ms rồi đứng 150–500 ms chờ ghép hình — trung vị vẫn
 * "60 fps" trong khi mắt thấy 5–10 khung/giây. Bỏ qua khi tab ẩn (rAF bị hãm, số đo vô nghĩa).
 */
export function probeFps(ms: number, done: (fps: number) => void): () => void {
  if (typeof requestAnimationFrame !== 'function') return () => {};
  let frames = 0;
  let start = 0;
  let id = 0;
  const tick = (now: number) => {
    if (document.hidden) return;
    if (!start) start = now;
    else frames++;
    if (now - start < ms) {
      id = requestAnimationFrame(tick);
      return;
    }
    done(Math.round((frames * 1000) / (now - start)));
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}

/**
 * Mức chuyển động nên hạ xuống theo fps đo được (null = giữ). Ngưỡng cho màn chuyển: < 12 fps thì 'static' (đổi trời
 * 0,6 s chỉ mờ dần, bớt hẳn chuyển động liên tục), < 22 fps thì 'lite'. Lúc đứng yên: < 30 fps thì 'lite'.
 */
export function tierForFps(fps: number, during: 'transition' | 'idle'): 'lite' | 'static' | null {
  if (during === 'transition') return fps < 12 ? 'static' : fps < 22 ? 'lite' : null;
  return fps < 30 ? 'lite' : null;
}
