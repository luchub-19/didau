// Vé đi chơi (docs/EXPORT-CARD.md): chữ chơi chữ ổn định theo mã phòng, ghế, ngày, giờ lớn, mật độ, QR, khung bản đồ.
import '../i18n';
import { describe, expect, it } from 'vitest';
import i18n from '../i18n';
import {
  MAX_PUN_CHARS,
  bigTime,
  clip,
  hashCode,
  isFinalStatus,
  orderPassengers,
  pickVariant,
  seatLabel,
  stampDate,
  stopDensity,
  ticketDate,
  ticketPuns,
} from '../stage/card/ticketCopy';
import { qrPath } from '../stage/card/qr';
import { mapSpec, maxStopsFor, titleStyle } from '../stage/card/ticketLayout';
import { arcControl, ticketMapStyle } from '../stage/card/routeMapSnapshot';
import { cardFileName } from '../stage/card/exportCard';
import type { StyleSpecification } from 'maplibre-gl';

const t = i18n.getFixedT('vi');
const tEn = i18n.getFixedT('en');

describe('ticketCopy', () => {
  it('hashCode/pickVariant ổn định và nằm trong khoảng', () => {
    expect(hashCode('4BGWPV')).toBe(hashCode('4BGWPV'));
    for (const code of ['A', 'B', '4BGWPV', 'HQJBB3', '']) {
      const v = pickVariant(code, 'class', 4);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(4);
    }
    expect(pickVariant('X', 'class', 1)).toBe(0);
  });

  it('clip cắt có dấu "…" và giữ chuỗi ngắn', () => {
    expect(clip('Bụng đói')).toBe('Bụng đói');
    const long = clip('Nhà Nguyễn Văn Khánh');
    expect([...long].length).toBeLessThanOrEqual(MAX_PUN_CHARS);
    expect(long.endsWith('…')).toBe(true);
  });

  it('seatLabel: 3 ghế một hàng', () => {
    expect([0, 1, 2, 3, 5, 6].map(seatLabel)).toEqual(['A1', 'A2', 'A3', 'B1', 'B3', 'C1']);
  });

  it('orderPassengers: theo giờ vào phòng, bỏ người đã rời', () => {
    const ms = [
      { id: 'a', nickname: 'A', avatar_url: null, joined_at: '2026-12-03T00:00:00Z' },
      { id: 'b', nickname: 'B', avatar_url: null, joined_at: '2026-12-01T00:00:00Z' },
      { id: 'c', nickname: 'C', avatar_url: null, joined_at: '2026-12-02T00:00:00Z', is_active: false },
    ];
    expect(orderPassengers(ms).map((m) => m.id)).toEqual(['b', 'a']);
  });

  it('isFinalStatus: chỉ FINALIZED trở đi', () => {
    expect(isFinalStatus('PLANNING')).toBe(false);
    expect(isFinalStatus('VOTING')).toBe(false);
    expect(isFinalStatus('FINALIZED')).toBe(true);
    expect(isFinalStatus('COMPLETED')).toBe(true);
    expect(isFinalStatus(undefined)).toBe(false);
  });

  it('ticketDate / stampDate VI-EN, ngày lỗi → rỗng', () => {
    expect(ticketDate('2026-12-12', 'vi')).toBe('T7 · 12/12');
    expect(ticketDate('2026-12-13', 'vi')).toBe('CN · 13/12');
    expect(ticketDate('2026-12-12', 'en')).toBe('Sat · Dec 12');
    expect(ticketDate('bad', 'vi')).toBe('');
    expect(stampDate('2026-12-12')).toBe('12·12·2026');
    expect(stampDate(undefined)).toBe('');
  });

  it('bigTime: VI 24h nguyên chuỗi, EN tách AM/PM', () => {
    expect(bigTime(1050, 'vi')).toEqual({ main: '17:30', suffix: '' });
    expect(bigTime(1050, 'en')).toEqual({ main: '5:30', suffix: 'PM' });
  });

  it('ticketPuns: cổng = nhà host, hành lý theo loại quán, cùng mã phòng → cùng câu', () => {
    const a = ticketPuns({ code: '4BGWPV', hostName: 'Khánh', firstCategory: 'FOOD' }, t);
    expect(a.gate).toBe('Nhà Khánh');
    expect(a.bag).toBe('Bụng đói');
    expect(ticketPuns({ code: '4BGWPV', hostName: 'Khánh', firstCategory: 'FOOD' }, t)).toEqual(a);
    expect(ticketPuns({ code: 'X', firstCategory: 'DRINK' }, t).bag).toBe('Tâm sự');
    expect(ticketPuns({ code: 'X', hostName: null }, t).gate).toMatch(/^Cổng số [1-9]$/);
    const en = ticketPuns({ code: 'X', hostName: 'Khánh', firstCategory: 'SHOPPING' }, tEn);
    expect(en.gate).toBe("Khánh's");
    expect(en.bag).toBe('Thin wallet');
    for (const p of [a, en]) for (const v of Object.values(p)) expect([...v].length).toBeLessThanOrEqual(MAX_PUN_CHARS);
  });

  it('stopDensity: ≤3 đủ, 4 gọn, ≥5 chặt', () => {
    expect([1, 3, 4, 5, 6].map(stopDensity)).toEqual(['full', 'full', 'compact', 'tight', 'tight']);
  });
});

describe('ticketLayout', () => {
  it('titleStyle: ngắn to 1 dòng; dài nhỏ lại 2 dòng (chat bỏ dải phố)', () => {
    expect(titleStyle('Tất niên hội HK4', 'post')).toEqual({ size: 27, lines: 1, band: true });
    expect(titleStyle('Một tối thật dài khám phá ẩm thực Sài Gòn', 'post')).toMatchObject({ lines: 2, band: false });
    expect(titleStyle('Một tối thật dài khám phá ẩm thực Sài Gòn', 'story').lines).toBe(2);
  });

  it('maxStopsFor: story tiêu đề 2 dòng bớt một điểm', () => {
    expect(maxStopsFor('story', 'Ngắn')).toBe(maxStopsFor('post', 'Ngắn'));
    expect(maxStopsFor('story', 'Một tối thật dài khám phá ẩm thực Sài Gòn')).toBe(maxStopsFor('story', 'Ngắn') - 1);
  });

  it('mapSpec: góc trên-phải chừa chỗ cho con dấu', () => {
    for (const s of [mapSpec('post', true), mapSpec('story', true)]) {
      expect(s.padding.right).toBeGreaterThan(s.padding.left);
      expect(s.padding.top).toBeGreaterThan(s.padding.bottom);
    }
    expect(mapSpec('story', false).height).toBeGreaterThan(mapSpec('story', true).height);
  });

  it('cardFileName theo khung', () => {
    expect(cardFileName('ABC123')).toBe('tripper-abc123.png');
    expect(cardFileName('ABC123', 'story')).toBe('tripper-abc123-story.png');
  });
});

describe('qrPath', () => {
  it('mã hoá link thành path vuông, có 3 ô định vị ở góc', () => {
    const q = qrPath('https://tripper.test/rooms/r1?code=ABC123')!;
    expect(q.size).toBeGreaterThanOrEqual(21);
    expect(q.d.startsWith('M0 0h7')).toBe(true); // hàng đầu của ô định vị trên-trái
    expect(qrPath('')).toBeNull();
  });
});

describe('routeMapSnapshot (phần thuần)', () => {
  it('arcControl lệch vuông góc với đoạn thẳng', () => {
    const c = arcControl({ x: 0, y: 0 }, { x: 100, y: 0 });
    expect(c.x).toBe(50);
    expect(c.y).toBeCloseTo(28);
  });

  it('ticketMapStyle bỏ chữ/raster/ray, tô màu giấy vé', () => {
    const base = {
      version: 8,
      sources: { v: { type: 'vector', url: 'x' }, r: { type: 'raster', tiles: ['x'] } },
      sprite: 'x',
      glyphs: 'x',
      layers: [
        { id: 'background', type: 'background', paint: {} },
        { id: 'water', type: 'fill', source: 'v', 'source-layer': 'water', paint: {} },
        { id: 'road_rail', type: 'line', source: 'v', 'source-layer': 'transportation', paint: {} },
        { id: 'label', type: 'symbol', source: 'v', 'source-layer': 'place', layout: {} },
        { id: 'hill', type: 'raster', source: 'r' },
      ],
    } as unknown as StyleSpecification;
    const s = ticketMapStyle(base, 'dark');
    expect(s.layers.map((l) => l.id)).toEqual(['background', 'water']);
    expect(Object.keys(s.sources)).toEqual(['v']);
    expect(s.sprite).toBeUndefined();
    expect((s.layers[0] as unknown as { paint: Record<string, string> }).paint['background-color']).toBe('#13213a');
  });
});
