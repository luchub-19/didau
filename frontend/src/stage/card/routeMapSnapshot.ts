// Dựng ảnh bản đồ nền cho thẻ "vé đi chơi" (docs/EXPORT-CARD.md): style tối giản từ liberty (chỉ đường, sông, công viên,
// khối nhà 2D — không chữ/POI) tô lại theo màu giấy vé, rồi vẽ tuyến cong kiểu "đường bay" + ghim số 1..N ở 2× DPI.
// Trả data URL PNG (không dính CORS khi `html-to-image` chụp thẻ). Một điểm → bản đồ quanh quán với một ghim.
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { MAP_STYLE_URL } from '../../config';
import type { CardPalette } from './TripCard';
import type { MapSpec } from './ticketLayout';

export interface RouteMapStop {
  index: number;
  lat: number;
  lng: number;
}

const SNAPSHOT_TIMEOUT_MS = 6500;
const SINGLE_ZOOM = 15.6;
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

/** Màu nền bản đồ theo giấy vé (ban ngày: giấy kem; ban đêm: xanh than) + màu tuyến/ghim. Chỉ là dữ liệu. */
export const TICKET_MAP_COLORS = {
  light: {
    background: '#f4ecdf', water: '#b9d8e8', green: '#dfe8cf', land: '#efe5d4', building: '#e7dccb',
    minor: '#ffffff', major: '#fbf3e3', casing: '#e2d4bd',
    line: '#0d857b', pin: '#0d857b', pinInk: '#ffffff', ring: '#ffffff',
  },
  dark: {
    background: '#13213a', water: '#0c2a44', green: '#16303a', land: '#162641', building: '#1c2d4a',
    minor: '#253a5c', major: '#33507a', casing: '#13213a',
    line: '#5eead4', pin: '#2dd4bf', pinInk: '#0b1628', ring: '#0b1628',
  },
} as const;

type MapColors = (typeof TICKET_MAP_COLORS)[CardPalette];

const DROP_TYPES = new Set(['symbol', 'fill-extrusion', 'raster', 'hillshade', 'heatmap']);
const DROP_ID = /^(boundary|road_area_pattern)|rail/;
const PATTERN_PROPS = ['fill-pattern', 'line-pattern', 'background-pattern', 'fill-extrusion-pattern'];

function layerColor(layer: LayerSpecification, c: MapColors): string | null {
  const id = layer.id;
  const src = 'source-layer' in layer ? layer['source-layer'] : undefined;
  if (layer.type === 'background') return c.background;
  if (src === 'water' || src === 'waterway') return c.water;
  if (src === 'park' || /landcover_(wood|grass|wetland)/.test(id)) return c.green;
  if (src === 'landuse' || src === 'landcover' || src === 'aeroway') return c.land;
  if (src === 'building') return c.building;
  if (src === 'transportation') {
    if (/casing/.test(id)) return c.casing;
    if (/motorway|trunk|primary|secondary|tertiary|link/.test(id)) return c.major;
    return c.minor;
  }
  return null;
}

/** Style rút gọn tô theo màu giấy vé: bỏ chữ, sprite, glyphs, đường ray, mẫu tô. Hàm thuần. */
export function ticketMapStyle(base: StyleSpecification, palette: CardPalette): StyleSpecification {
  const c = TICKET_MAP_COLORS[palette];
  const layers = base.layers
    .filter((l) => {
      if (DROP_TYPES.has(l.type) || DROP_ID.test(l.id)) return false;
      const paint = ('paint' in l && l.paint) || {};
      return !PATTERN_PROPS.some((k) => k in paint);
    })
    .map((l): LayerSpecification => {
      const color = layerColor(l, c);
      if (!color) return l;
      const paint = { ...(('paint' in l && l.paint) || {}) } as Record<string, unknown>;
      if (l.type === 'background') paint['background-color'] = color;
      else if (l.type === 'fill') {
        paint['fill-color'] = color;
        paint['fill-opacity'] = 1;
        delete paint['fill-outline-color'];
      } else if (l.type === 'line') paint['line-color'] = color;
      return { ...l, paint } as LayerSpecification;
    });
  const sources = Object.fromEntries(
    Object.entries(base.sources).filter(([, s]) => s.type !== 'raster' && s.type !== 'raster-dem'),
  );
  const rest: StyleSpecification = { ...base };
  delete rest.sprite;
  delete rest.glyphs;
  delete rest.terrain;
  return { ...rest, sources, layers };
}

function cacheKey(stops: readonly RouteMapStop[], palette: CardPalette, spec: MapSpec): string {
  const coords = stops.map((s) => `${s.index}:${s.lat.toFixed(4)},${s.lng.toFixed(4)}`).join(';');
  const p = spec.padding;
  return `v2|${palette}|${spec.width}x${spec.height}|${p.top},${p.right},${p.bottom},${p.left}|${coords}`;
}

/** Điểm điều khiển của đường cong giữa a → b: lệch vuông góc 28% độ dài, như đường bay trên vé. */
export function arcControl(a: { x: number; y: number }, b: { x: number; y: number }, k = 0.28): { x: number; y: number } {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;
  return { x: mx - (b.y - a.y) * k, y: my + (b.x - a.x) * k };
}

/** Vẽ tuyến cong chấm tròn 1 → 2 → … → N và ghim tròn đánh số, sắc nét ở 2× DPI. */
function drawOverlay(
  ctx: CanvasRenderingContext2D,
  pts: readonly { index: number; x: number; y: number }[],
  palette: CardPalette,
  dpr: number,
): void {
  const c = TICKET_MAP_COLORS[palette];
  const r = 10.5;
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.lineCap = 'round';
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const ctl = arcControl(a, b);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(ctl.x, ctl.y, b.x, b.y);
    ctx.strokeStyle = c.ring;
    ctx.lineWidth = 6;
    ctx.setLineDash([]);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(ctl.x, ctl.y, b.x, b.y);
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 2.6;
    ctx.setLineDash([0.1, 6]);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  for (const p of pts) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.3)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fillStyle = c.pin;
    ctx.fill();
    ctx.restore();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = c.ring;
    ctx.stroke();
    ctx.font = "800 11.5px 'Be Vietnam Pro', system-ui, sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = c.pinInk;
    ctx.fillText(String(p.index + 1), p.x, p.y + 0.5);
  }
  ctx.restore();
}

/**
 * Dựng bản đồ nền bao trọn các điểm (lề theo `spec.padding`, góc trên-phải chừa cho con dấu).
 * Trả `data:image/png;base64,...` hoặc `null` nếu không có điểm / thiếu WebGL / lỗi mạng.
 */
export async function renderRouteMapSnapshot(
  stops: readonly RouteMapStop[],
  palette: CardPalette,
  spec: MapSpec,
): Promise<string | null> {
  if (stops.length < 1 || typeof document === 'undefined' || typeof window === 'undefined') return null;

  const key = cacheKey(stops, palette, spec);
  const cached = SNAPSHOT_CACHE.get(key);
  if (cached) return cached;

  const { width, height, padding } = spec;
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
    const style = ticketMapStyle(base, palette);
    const common = {
      container,
      style,
      interactive: false,
      attributionControl: false as const,
      preserveDrawingBuffer: true,
      fadeDuration: 0,
      pixelRatio: dpr,
      trackResize: false,
      renderWorldCopies: false,
    };
    if (stops.length === 1) {
      map = new maplibre.Map({ ...common, center: [stops[0].lng, stops[0].lat], zoom: SINGLE_ZOOM });
      // Ghim lệch theo lề (lề phải lớn → ghim dịch trái) cho khớp vùng không bị con dấu che
      map.setPadding(padding);
    } else {
      const bounds = stops.reduce(
        (b, s) => b.extend([s.lng, s.lat]),
        new maplibre.LngLatBounds([stops[0].lng, stops[0].lat], [stops[0].lng, stops[0].lat]),
      );
      map = new maplibre.Map({ ...common, bounds, fitBoundsOptions: { padding, maxZoom: 16 } });
    }

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('route map snapshot timeout')), SNAPSHOT_TIMEOUT_MS);
      map!.once('idle', () => {
        clearTimeout(timer);
        resolve();
      });
    });

    const out = document.createElement('canvas');
    out.width = width * dpr;
    out.height = height * dpr;
    const ctx = out.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(map.getCanvas(), 0, 0, out.width, out.height);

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
      // bỏ qua lỗi dọn dẹp
    }
    container.remove();
  }
}
