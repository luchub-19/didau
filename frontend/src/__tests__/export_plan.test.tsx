// T-82: xuất kế hoạch — routeSketch, planText, cắt danh sách, tên tệp, markup tĩnh TripCard VI/EN, mô tả `.ics` có chặng.
// Môi trường test là node: chỉ hàm thuần + markup tĩnh (dựng PNG thật kiểm bằng Chrome, xem PROGRESS).
import '../i18n';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import i18n from '../i18n';
import { mockRoom, mockScheduleItems } from '../mocks/mockData';
import { routeSketch } from '../stage/card/routeSketch';
import {
  buildPlanText,
  describeLongDate,
  limitList,
  shortAddress,
  sortPlanItems,
  type PlanLeg,
} from '../stage/card/planText';
import { cardFileName } from '../stage/card/exportCard';
import { MAX_CARD_STOPS, TripCard } from '../stage/card/TripCard';
import { qrPath } from '../stage/card/qr';
import { buildScheduleIcs } from '../stage/reveal/actions';
import type { Member, ScheduleItem } from '../types';

const URL_ROOM = 'https://tripper.test/rooms/r1?code=ABC123';
const room = { ...mockRoom, title: 'Tối thứ Bảy', event_date: '2026-11-07', start_minute: 1080, end_minute: 1350, code: 'ABC123' };

const item = (n: number, over: Partial<ScheduleItem> = {}): ScheduleItem => ({
  ...mockScheduleItems[0],
  id: `it-${n}`,
  place_id: `p-${n}`,
  place_name: `Quán ${n}`,
  place_address: `${n} Nguyễn Huệ, Quận 1, TP.HCM`,
  day_offset: 0,
  start_minute: 1080 + n * 70,
  end_minute: 1080 + n * 70 + 60,
  order_index: n,
  note: null,
  ...over,
});
const items = (count: number) => Array.from({ length: count }, (_, i) => item(i));
const member = (n: number): Member => ({
  id: `m-${n}`,
  room_id: 'r1',
  nickname: `Bạn ${n}`,
  avatar_url: null,
  role: 'MEMBER',
  is_active: true,
  joined_at: '2026-11-01T00:00:00Z',
});
const members = (count: number) => Array.from({ length: count }, (_, i) => member(i));
const places = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    id: `p-${i}`,
    category: 'FOOD' as const,
    latitude: 10.77 + i * 0.01,
    longitude: 106.69 + (i % 2) * 0.01,
  }));

afterEach(async () => {
  await i18n.changeLanguage('vi');
});

describe('T-82: routeSketch', () => {
  it('1 điểm hoặc không điểm nào có toạ độ → null', () => {
    expect(routeSketch([{ lat: 10.7, lng: 106.7 }], 400, 100)).toBeNull();
    expect(routeSketch([{ lat: null, lng: null }, {}], 400, 100)).toBeNull();
    expect(routeSketch([], 400, 100)).toBeNull();
  });

  it('2 điểm: nằm trong khung, bắc ở trên, giữ thứ tự', () => {
    const s = routeSketch([{ lat: 10.78, lng: 106.69 }, { lat: 10.76, lng: 106.71 }], 400, 100, 10)!;
    expect(s.nodes).toHaveLength(2);
    expect(s.nodes[0].y).toBeLessThan(s.nodes[1].y); // điểm đầu ở phía bắc → y nhỏ hơn
    for (const n of s.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(10);
      expect(n.x).toBeLessThanOrEqual(390);
      expect(n.y).toBeGreaterThanOrEqual(10);
      expect(n.y).toBeLessThanOrEqual(90);
    }
    expect(s.points.split(' ')).toHaveLength(2);
  });

  it('trùng toạ độ: không NaN, đặt giữa khung', () => {
    const s = routeSketch([{ lat: 10.77, lng: 106.7 }, { lat: 10.77, lng: 106.7 }], 400, 100)!;
    for (const n of s.nodes) {
      expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true);
      expect(n.x).toBe(200);
      expect(n.y).toBe(50);
    }
  });

  it('thiếu toạ độ ở giữa: bỏ điểm đó, các điểm còn lại giữ index gốc', () => {
    const s = routeSketch([{ lat: 10.78, lng: 106.69 }, {}, { lat: 10.76, lng: 106.71 }], 400, 100)!;
    expect(s.nodes.map((n) => n.index)).toEqual([0, 2]);
  });

  it('trải dọc theo một trục: không chia cho 0', () => {
    const s = routeSketch([{ lat: 10.77, lng: 106.69 }, { lat: 10.77, lng: 106.72 }], 400, 100)!;
    expect(s.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
    expect(s.nodes[0].y).toBe(s.nodes[1].y);
    expect(s.nodes[0].x).toBeLessThan(s.nodes[1].x);
  });
});

describe('T-82: cắt danh sách, tên tệp, địa chỉ', () => {
  it('limitList', () => {
    expect(limitList([1, 2, 3], 6)).toEqual({ shown: [1, 2, 3], extra: 0 });
    expect(limitList([1, 2, 3, 4, 5, 6, 7, 8], 6)).toEqual({ shown: [1, 2, 3, 4, 5, 6], extra: 2 });
    expect(limitList([], 6)).toEqual({ shown: [], extra: 0 });
  });

  it('cardFileName: tripper-<mã>.png, mã lạ được làm sạch', () => {
    expect(cardFileName('ABC123')).toBe('tripper-abc123.png');
    expect(cardFileName(' a/b?c ')).toBe('tripper-abc.png');
    expect(cardFileName('')).toBe('tripper-plan.png');
  });

  it('shortAddress: hai đoạn đầu, cắt dài, rỗng', () => {
    expect(shortAddress('12 Lê Lợi, Quận 1, TP.HCM')).toBe('12 Lê Lợi, Quận 1');
    expect(shortAddress(null)).toBe('');
    expect(shortAddress('')).toBe('');
    expect(shortAddress('x'.repeat(80)).length).toBeLessThanOrEqual(48);
    expect(shortAddress('x'.repeat(80)).endsWith('…')).toBe(true);
  });

  it('sortPlanItems theo ngày rồi giờ', () => {
    const sorted = sortPlanItems([item(2, { day_offset: 1 }), item(1, { start_minute: 1300 }), item(0, { start_minute: 1000 })]);
    expect(sorted.map((i) => i.id)).toEqual(['it-0', 'it-1', 'it-2']);
  });

  it('describeLongDate VI/EN', () => {
    expect(describeLongDate('2026-11-07', 'vi')).toBe('Thứ Bảy (07/11/2026)');
    expect(describeLongDate('2026-11-07', 'en')).toBe('Saturday (Nov 7, 2026)');
    expect(describeLongDate('bad', 'vi')).toBe('');
  });
});

describe('T-82: planText', () => {
  const base = { room, members: members(2), url: URL_ROOM };

  it('VI: định dạng gọn tiêu đề + ngày/khung giờ + các chặng thụt lề 4 khoảng trắng', () => {
    const text = buildPlanText({ ...base, items: items(2), lang: 'vi', t: i18n.getFixedT('vi') });
    const lines = text.split('\n');
    expect(lines).toEqual([
      '🎉 KẾ HOẠCH ĐI CHƠI: Tối thứ Bảy',
      '📅 Thứ Bảy (07/11/2026) | Khung giờ: 18:00 – 22:30',
      '    📍 18:00 – 19:00: Quán 0 (0 Nguyễn Huệ, Quận 1)',
      '    📍 19:10 – 20:10: Quán 1 (1 Nguyễn Huệ, Quận 1)',
    ]);
    expect(text).not.toContain('🛵');
    expect(text).not.toContain('👥');
    expect(text).not.toContain('💡');
    expect(text).not.toContain('👉');
  });

  it('EN: dùng giờ 12h và nhãn tiếng Anh, thụt lề 4 khoảng trắng', () => {
    const text = buildPlanText({ ...base, items: items(1), lang: 'en', t: i18n.getFixedT('en') });
    expect(text).toBe(
      [
        '🎉 PLAN FOR THE OUTING: Tối thứ Bảy',
        '📅 Saturday (Nov 7, 2026) | Time window: 6 – 10:30 PM',
        '    📍 6 – 7 PM: Quán 0 (0 Nguyễn Huệ, Quận 1)',
      ].join('\n'),
    );
  });

  it('không kèm dòng di chuyển/thành viên/link ngay cả khi truyền legs và feasibility', () => {
    const legs: PlanLeg[] = [{ fromId: 'it-0', toId: 'it-1', minutes: 20, km: 3.2, estimated: true }];
    const text = buildPlanText({
      ...base,
      items: items(2),
      lang: 'vi',
      t: i18n.getFixedT('vi'),
      legs,
      feasibility: { spareMinutes: 65, estimated: true },
    });
    expect(text).not.toContain('🛵');
    expect(text).not.toContain('💡');
    expect(text).not.toContain('👥');
    expect(text).not.toContain('👉');
  });

  it('thiếu địa chỉ: không in ngoặc trống', () => {
    const text = buildPlanText({
      ...base,
      items: [item(0, { place_address: null })],
      lang: 'vi',
      t: i18n.getFixedT('vi'),
    });
    expect(text).toContain('    📍 18:00 – 19:00: Quán 0');
    expect(text).not.toContain('()');
  });
});

describe('Vé đi chơi: TripCard markup tĩnh', () => {
  const render = (over: Partial<Parameters<typeof TripCard>[0]> = {}) =>
    renderToStaticMarkup(
      <TripCard
        room={room}
        items={items(3)}
        places={places(3)}
        members={members(2)}
        palette="light"
        lang="vi"
        qr={qrPath(URL_ROOM)}
        {...over}
      />,
    );

  it('khung chat 540×675 mặc định, story 540×960; palette theo prop', () => {
    const html = render();
    expect(html).toMatch(/data-palette="light"/);
    expect(html).toMatch(/data-format="post"/);
    expect(html).toMatch(/width:540px;height:675px/);
    expect(render({ format: 'story' })).toMatch(/width:540px;height:960px/);
    expect(render({ palette: 'dark' })).toMatch(/tk-night/);
  });

  it('VI: tên buổi, giờ đầu–cuối cỡ lớn, nhãn vé, ô chơi chữ, QR, dấu bản nháp', () => {
    const html = render();
    expect(html).toContain('Tối thứ Bảy');
    expect(html).toContain('THẺ LÊN XE');
    expect(html).toContain('CHUYẾN TRP ABC123');
    expect(html).toContain('T7 · 07/11');
    expect(html).toContain('19:10'); // giờ bắt đầu điểm thứ hai
    expect(html).toContain('Bụng đói'); // quán đầu là FOOD
    expect(html).toContain('data-testid="trip-card-qr"');
    expect(html).toContain('BẢN NHÁP'); // phòng mock chưa chốt
    expect(html).toContain('aria-label="Tripper"');
    expect(html).toContain('data-testid="trip-card-sketch"');
    expect(html).not.toContain('trip-card-more');

    const withMap = render({ mapImage: 'data:image/png;base64,abc' });
    expect(withMap).toContain('data-testid="trip-card-map"');
    expect(withMap).not.toContain('data-testid="trip-card-sketch"');
    expect(render({ qr: null })).not.toContain('trip-card-qr');
  });

  it('phòng đã chốt → dấu ĐÃ CHỐT kèm ngày', () => {
    const html = render({ room: { ...room, status: 'FINALIZED' } });
    expect(html).toContain('ĐÃ CHỐT');
    expect(html).toContain('07·11·2026');
    expect(html).toContain('data-done="true"');
  });

  it('EN: giờ 12h tách hậu tố, nhãn tiếng Anh', async () => {
    await i18n.changeLanguage('en');
    const html = render({ lang: 'en' });
    expect(html).toContain('BOARDING PASS');
    expect(html).toContain('Sat · Nov 7');
    expect(html).toContain('7:10 PM');
    expect(html).toContain('<small>PM</small>');
    expect(html).not.toContain('THẺ LÊN XE');
  });

  it('nhiều điểm: tối đa MAX_CARD_STOPS + "+N điểm nữa"; một điểm → không phác thảo, "Về nhà"', () => {
    const html = render({ items: items(9), places: places(9), members: members(12) });
    expect(html.match(/class="tk-stop"/g)).toHaveLength(MAX_CARD_STOPS);
    expect(html).toContain(`+${9 - MAX_CARD_STOPS} điểm nữa`);
    expect(html).toContain('tk-tight');
    const one = render({ items: items(1), places: places(1) });
    expect(one).not.toContain('trip-card-sketch');
    expect(one).toContain('Về nhà');
    expect(one).toContain('1 điểm · ở lì');
  });

  it('hành khách: ghế theo thứ tự vào phòng, ★ cho host, quá 6 người → "+N"', () => {
    const ms = [
      { ...member(0), joined_at: '2026-11-02T00:00:00Z' },
      { ...member(1), role: 'HOST' as const, joined_at: '2026-11-01T00:00:00Z' },
    ];
    const html = render({ members: ms });
    expect(html.indexOf('Bạn 1')).toBeLessThan(html.indexOf('Bạn 0'));
    expect(html).toContain('GHẾ A1');
    expect(html).toContain('Nhà Bạn 1'); // ô CỔNG = nhà host
    expect(html.match(/tk-crown/g)).toHaveLength(1);
    expect(render({ members: members(9) })).toContain('+4');
  });

  it('có legs: dòng chặng + tổng phút đi xe; thiếu thì chỉ số điểm', () => {
    const withLegs = render({ legs: [{ fromId: 'it-0', toId: 'it-1', minutes: 12, km: 3.2 }] });
    expect(withLegs).toContain('~12′ · 3,2 km');
    expect(withLegs).toContain('3 điểm · 12′ đi xe');
    const plain = render();
    expect(plain).not.toContain('trip-card-leg');
    expect(plain).toContain('3 điểm');
  });
});

describe('T-82: buildScheduleIcs có chặng di chuyển', () => {
  const ics = (legs?: { fromItemId: string; text: string }[], note: string | null = null) =>
    buildScheduleIcs({
      room: { id: 'r1', title: 'Tối', event_date: '2026-11-07' },
      items: [item(0, { note }), item(1)],
      legs,
      url: URL_ROOM,
      now: new Date('2026-11-01T00:00:00Z'),
    }).replace(/\r\n /g, ''); // bỏ gập dòng để so chuỗi

  it('không có legs: không DESCRIPTION (khi không ghi chú)', () => {
    expect(ics()).not.toContain('DESCRIPTION');
  });

  it('có legs: mô tả của mục trước có dòng chặng, ghi chú đứng trước', () => {
    const out = ics([{ fromItemId: 'it-0', text: 'Đi tiếp tới Quán 1: ~20 phút' }], 'Mang áo khoác');
    expect(out).toContain('DESCRIPTION:Mang áo khoác\\nĐi tiếp tới Quán 1: ~20 phút');
    expect(out.match(/DESCRIPTION/g)).toHaveLength(1);
  });
});
