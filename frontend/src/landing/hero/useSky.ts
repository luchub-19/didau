// Trời của landing theo theme: Sáng = ngày (mây, mặt trời), Tối = đêm (sao, trăng). Bầu trời hero chuyển ~2 s theo
// data-sky (hero.css + skyMotion.ts); màu cả trang lật một lần ở giữa màn chuyển (data-ink, xem landing.css).
// Hook này chỉ quyết định trạng thái; vẽ là việc của CSS.
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import type { MotionTier } from '../../motion/useMotionTier';
import { useTheme } from '../../theme/useTheme';
import type { Sky } from './skyShow';

export type { Sky } from './skyShow';

/** Thời lượng chuyển ngày/đêm (ms), khớp `--sky-t` của landing.css; mức static ngắn hơn. */
export const SKY_MS = 2000;
export const SKY_MS_STATIC = 600;
/**
 * Lúc lật màu trang, tính theo phần thời lượng màn chuyển: với đường cong `--sky-ease` (0.55, 0, 0.3, 1), trời qua
 * nửa chừng ở ~44% thời gian (đang ráng hồng, chữ hai màu đều đọc được trên nền đó).
 */
export const INK_AT = 0.44;

const DARK_QUERY = '(prefers-color-scheme: dark)';

function subscribeScheme(cb: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mql = window.matchMedia(DARK_QUERY);
  mql.addEventListener?.('change', cb);
  return () => mql.removeEventListener?.('change', cb);
}

const systemDark = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;

/**
 * Mùa Noel: 1/12 → hết 1/1 theo giờ máy người xem. `?xmas=on|off` ép bật/tắt để thử ngoài mùa.
 */
export function isXmasSeason(now: Date, search = ''): boolean {
  const forced = new URLSearchParams(search).get('xmas');
  if (forced === 'on') return true;
  if (forced === 'off') return false;
  return now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 1);
}

export interface SkyState {
  sky: Sky;
  /** Màu trang lúc render đầu (data-ink); các lần sau hook tự đặt thuộc tính trên gốc, không render lại React. */
  initialInk: Sky;
  /** false ở khung đầu: trang hiện ngay đúng trời, không chạy màn chuyển lúc tải. */
  animate: boolean;
  xmas: boolean;
}

/** `rootRef` = phần tử `.landing` mang data-ink. */
export function useSky(rootRef: RefObject<HTMLElement>, tier: MotionTier): SkyState {
  const { theme } = useTheme();
  // useTheme không render lại khi hệ điều hành đổi sáng/tối ở chế độ 'system' ⇒ tự nghe matchMedia
  const dark = useSyncExternalStore(subscribeScheme, systemDark, () => false);
  const resolved = theme === 'system' ? (dark ? 'dark' : 'light') : theme;
  const sky: Sky = resolved === 'light' ? 'day' : 'night';

  const [animate, setAnimate] = useState(false);
  const [initialInk] = useState<Sky>(sky);
  const skyMs = tier === 'static' ? SKY_MS_STATIC : SKY_MS;

  // Lật màu trang ở giữa màn chuyển: đặt thẳng thuộc tính (một lần tính lại style cả trang, không render lại React)
  useEffect(() => {
    const root = rootRef.current;
    if (!root || root.dataset.ink === sky) return;
    const id = setTimeout(() => {
      root.dataset.ink = sky;
    }, skyMs * INK_AT);
    return () => clearTimeout(id);
  }, [sky, skyMs, rootRef]);

  // Bật transition sau hai khung: khung đầu đã vẽ đúng trời
  useEffect(() => {
    let id2 = 0;
    const id1 = requestAnimationFrame(() => {
      id2 = requestAnimationFrame(() => setAnimate(true));
    });
    return () => {
      cancelAnimationFrame(id1);
      cancelAnimationFrame(id2);
    };
  }, []);

  const [xmas] = useState(() => isXmasSeason(new Date(), typeof window !== 'undefined' ? window.location.search : ''));

  return { sky, initialInk, animate, xmas };
}
