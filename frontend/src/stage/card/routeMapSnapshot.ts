// Dựng ảnh bản đồ nền tối giản (light / dark) kèm tuyến nối & ghim số 1..N cho thẻ xuất ảnh TripCard.
// Dùng lại style tối giản từ `thumbStyle` (chỉ đường phố, sông, công viên, khối nhà 2D — không POI rối mắt)
// rồi vẽ ghim + nét nối ở 2× DPI thành data URL PNG (không dính CORS khi `html-to-image` chụp thẻ).
import type { StyleSpecification } from 'maplibre-gl';
import { MAP_STYLE_URL } from '../../config';
import { thumbStyle } from '../../room/mapThumb';
import type { CardPalette } from './TripCard';

export interface RouteMapStop {
  index: number;
  lat: number;
  lng: number;
}

const SNAPSHOT_TIMEOUT_MS = 6500;
const SNAPSHOT_CACHE = new Map<string, string>();
let cachedBaseStyle: Promise<StyleSpecification> | null = null;

function loadBaseStyle(): Promise<StyleSpecification> {
  if (!cachedBaseStyle) {
    cachedBaseStyle = fetch(MAP_STYLE_URL)
      .then((res) => {
        if (!res.ok) throw new Error(`style ${res.status}`);
        return res.json() as Promise<StyleSpecification>;
      })
      .catch((err) => {
        cachedBaseStyle = null;
        throw err;
      });
  }
  return cachedBaseStyle;
}

function cacheKey(stops: readonly RouteMapStop[], palette: CardPalette, width: number, height: number): string {
  const coords = stops.map((s) => `${s.index}:${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join(';');
  return `${palette}|${width}x${height}|${coords}`;
}

/** Vẽ tuyến nối 1 → 2 → … → N kèm mũi tên nhỏ ở giữa mỗi đoạn và ghim đánh số sắc nét (2× DPI). */
function drawOverlay(
  ctx: CanvasRenderingContext2D,
  pts: readonly { index: number; x: number; y: number }[],
  palette: CardPalette,
  dpr: number,
): void {
  const isDark = palette === 'dark';
  const lineColor = isDark ? '#38BDF8' : '#0284C7';
  const casingColor = isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.92)';
  const pinFill = isDark ? '#14B8A6' : '#0D9488';
  const pinStroke = isDark ? '#0F172A' : '#FFFFFF';
  const pinText = isDark ? '#0F172A' : '#FFFFFF';

  ctx.save();
  ctx.scale(dpr, dpr);

  // 1. Nét viền ngoài (casing) để tuyến nối nổi bật trên mọi nền đường phố
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.strokeStyle = casingColor;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 2. Nét chính nối các điểm theo thứ tự hành trình
  ctx.beginPath();
  pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.strokeStyle = lineColor;
  ctx.lineWidth = 3.2;
  ctx.setLineDash([7, 5]);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.setLineDash([]);

  // 3. Mũi tên nhỏ chỉ hướng ở giữa mỗi chặng đủ dài
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist < 42) continue;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(4.5, 0);
    ctx.lineTo(-3.5, -4);
    ctx.lineTo(-1.5, 0);
    ctx.lineTo(-3.5, 4);
    ctx.closePath();
    ctx.strokeStyle = casingColor;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.fillStyle = lineColor;
    ctx.fill();
    ctx.restore();
  }

  // 4. Ghim tròn đánh số 1..N rõ ràng với bóng đổ nhẹ
  for (const p of pts) {
    ctx.save();
    ctx.shadowColor = isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(15, 23, 42, 0.28)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 11.5, 0, Math.PI * 2);
    ctx.fillStyle = pinFill;
    ctx.fill();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(p.x, p.y, 11.5, 0, Math.PI * 2);
    ctx.strokeStyle = pinStroke;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    ctx.font = "700 12px 'Be Vietnam Pro', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pinText;
    ctx.fillText(String(p.index + 1), p.x, p.y + 0.5);
  }

  ctx.restore();
}

/**
 * Dựng bản đồ tối giản (light cho Sunny Saigon, dark cho Saigon night) bao trọn các điểm dừng.
 * Trả về `data:image/png;base64,...` hoặc `null` nếu không đủ điểm / thiếu WebGL / lỗi mạng.
 */
export async function renderRouteMapSnapshot(
  stops: readonly RouteMapStop[],
  palette: CardPalette,
  width = 468,
  height = 148,
): Promise<string | null> {
  if (stops.length < 2 || typeof document === 'undefined' || typeof window === 'undefined') {
    return null;
  }

  const key = cacheKey(stops, palette, width, height);
  const cached = SNAPSHOT_CACHE.get(key);
  if (cached) return cached;

  const dpr = 2;
  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  Object.assign(container.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: `${width}px`,
    height: `${height}px`,
    pointerEvents: 'none',
    opacity: '0',
    contain: 'strict',
  });
  document.body.appendChild(container);

  let map: import('maplibre-gl').Map | null = null;
  try {
    const [maplibre, base] = await Promise.all([import('maplibre-gl'), loadBaseStyle()]);
    const style = thumbStyle(base, palette);

    const bounds = stops.reduce(
      (b, s) => b.extend([s.lng, s.lat]),
      new maplibre.LngLatBounds([stops[0].lng, stops[0].lat], [stops[0].lng, stops[0].lat]),
    );

    map = new maplibre.Map({
      container,
      style,
      bounds,
      fitBoundsOptions: {
        padding: { top: 28, right: 36, bottom: 28, left: 36 },
        maxZoom: 15.5,
      },
      interactive: false,
      attributionControl: false,
      preserveDrawingBuffer: true,
      fadeDuration: 0,
      pixelRatio: dpr,
      trackResize: false,
      renderWorldCopies: false,
    });

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('route map snapshot timeout')), SNAPSHOT_TIMEOUT_MS);
      const done = () => {
        clearTimeout(timer);
        resolve();
      };
      map!.once('idle', done);
      map!.once('error', () => {
        // Không huỷ ngay vì 1 tile lẻ lỗi; để timeout hoặc idle xử lý
      });
    });

    const out = document.createElement('canvas');
    out.width = width * dpr;
    out.height = height * dpr;
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(map.getCanvas(), 0, 0, out.width, out.height);

    // Lớp phủ nhẹ giúp tuyến nối và số thứ tự nổi bật, tối giản và dễ đọc hơn
    ctx.fillStyle = palette === 'dark' ? 'rgba(15, 23, 42, 0.18)' : 'rgba(248, 250, 252, 0.12)';
    ctx.fillRect(0, 0, out.width, out.height);

    const projected = stops.map((s) => {
      const p = map!.project([s.lng, s.lat]);
      return { index: s.index, x: p.x, y: p.y };
    });
    drawOverlay(ctx, projected, palette, dpr);

    const dataUrl = out.toDataURL('image/png');
    SNAPSHOT_CACHE.set(key, dataUrl);
    return dataUrl;
  } catch {
    return null;
  } finally {
    try {
      map?.remove();
    } catch {
      // ignore cleanup error
    }
    container.remove();
  }
}
