import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { addTargetFor, popoverPosition, railMask } from '../room/discoveryAdd';
import { DiscoveryCard } from '../components/places/DiscoveryCard';
import { cardPhotoSrc } from '../room/placeView';
import { ActivityTargetPicker } from '../components/activities/ActivityTargetPicker';

// Ô chữ nhật màn hình: khung chứa (cột) bắt đầu ở x=100, y=50, rộng 400
const container = { left: 100, top: 50, width: 400 };
const rect = (left: number, top: number, w = 44, h = 44) => ({
  left,
  top,
  right: left + w,
  bottom: top + h,
  width: w,
});
const pop = { width: 288, height: 160 };

describe('popoverPosition — bảng "Thêm vào hoạt động nào?" neo vào nút ＋', () => {
  it('đủ chỗ bên dưới: canh mép phải theo nút, toạ độ tính theo khung chứa', () => {
    const p = popoverPosition(rect(420, 200), container, pop, 900);
    expect(p.up).toBe(false);
    expect(p.left).toBe(420 + 44 - 100 - 288); // mép phải bảng = mép phải nút
    expect(p.top).toBe(200 + 44 - 50 + 8);
  });

  it('nút sát mép trái: kẹp bảng trong khung chứa, không tràn ra ngoài', () => {
    expect(popoverPosition(rect(110, 200), container, pop, 900).left).toBe(0);
  });

  it('nút sát mép phải (thẻ bị cắt ở mép dải): kẹp để bảng không vượt bề ngang khung', () => {
    expect(popoverPosition(rect(560, 200), container, pop, 900).left).toBe(400 - 288);
  });

  it('thiếu chỗ bên dưới màn hình → lật lên trên nút', () => {
    const p = popoverPosition(rect(420, 800), container, pop, 900);
    expect(p.up).toBe(true);
    expect(p.top).toBe(800 - 50 - 8 - 160);
  });

  it('trên dưới đều thiếu → giữ bên dưới (cột cuộn được, bảng trôi theo thẻ)', () => {
    expect(popoverPosition(rect(420, 100), container, pop, 250).up).toBe(false);
  });
});

describe('addTargetFor — khi nào bấm ＋ thêm thẳng, khi nào hỏi', () => {
  const two = [{ id: 'a' }, { id: 'b' }];
  it('đã chọn chặng ở thanh trên → thêm vào chặng đó', () => {
    expect(addTargetFor('b', two)).toBe('b');
  });
  it('chưa chọn chặng → luôn hỏi, kể cả phòng chỉ có 1 chặng (luật chọn tường minh, 65beca0)', () => {
    expect(addTargetFor(null, [{ id: 'a' }])).toBeNull();
  });
  it('≥2 chặng chưa chọn, hoặc chưa có chặng nào → null (mở bảng tại thẻ)', () => {
    expect(addTargetFor(null, two)).toBeNull();
    expect(addTargetFor(null, [])).toBeNull();
  });
  it('chặng đã chọn bị xoá → không dùng id cũ', () => {
    expect(addTargetFor('x', two)).toBeNull();
  });
});

describe('railMask — mép mờ chỉ ở phía còn thẻ', () => {
  it('vừa khít (không cuộn được) → không mặt nạ', () => {
    expect(railMask(true, true)).toBeUndefined();
  });
  it('ở đầu → chỉ mờ mép phải; ở cuối → chỉ mờ mép trái; giữa → cả hai', () => {
    expect(railMask(true, false)).toMatch(/^linear-gradient\(to left/);
    expect(railMask(false, true)).toMatch(/^linear-gradient\(to right, transparent, #000 32px\)$/);
    expect(railMask(false, false)).toContain('calc(100% - 32px)');
  });
});

describe('DiscoveryCard — nút ＋ mở bảng', () => {
  const base = { name: 'Phở Hoà', category: 'FOOD' as const, thumb: null, meta: '1 km', onOpen: () => {} };
  it('nút ＋ khai báo bảng nổi; đang mở → aria-expanded + aria-controls', () => {
    const closed = renderToStaticMarkup(<DiscoveryCard {...base} added={false} onAdd={() => {}} />);
    expect(closed).toContain('aria-haspopup="dialog"');
    expect(closed).toContain('aria-expanded="false"');
    const open = renderToStaticMarkup(<DiscoveryCard {...base} added={false} addExpanded onAdd={() => {}} />);
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain('aria-controls="discovery-add-popover"');
  });
  it('rê chuột chỉ dùng transform/màu, có tắt khi giảm chuyển động', () => {
    const html = renderToStaticMarkup(<DiscoveryCard {...base} added={false} onAdd={() => {}} />);
    expect(html).toContain('hover:-translate-y-0.5');
    expect(html).toContain('hover:scale-110');
    expect(html).toContain('motion-reduce:transition-none');
    expect(html).not.toMatch(/hover:shadow/);
  });
});

describe('ActivityTargetPicker size="lg" bare', () => {
  it('chưa có chặng: chip gợi ý 36px + ô nhập 40px, không khung viền ngoài', () => {
    const html = renderToStaticMarkup(
      <ActivityTargetPicker selectedId={null} onSelect={() => {}} size="lg" bare testId="p" />,
    );
    expect(html).toContain('min-h-[36px]');
    expect(html).toContain('h-10');
    expect(html).not.toContain('rounded-card border');
  });
});

describe('cardPhotoSrc — thẻ gợi ý tải ảnh Wikimedia bậc 330 px thay vì ~960 px', () => {
  const thumb = (w: number, host = 'thumb') =>
    `https://${host}.wikimedia.org/wikipedia/commons/thumb/1/1a/Beef_Pho.jpg/${w}px-Beef_Pho.jpg`;
  it('bản thu nhỏ rộng hơn 330 → 330, giữ query', () => {
    expect(cardPhotoSrc(`${thumb(960)}?utm_source=x&a=1`)).toBe(`${thumb(330)}?utm_source=x&a=1`);
    expect(cardPhotoSrc(thumb(640, 'upload'))).toBe(thumb(330, 'upload'));
  });
  it('đã ≤ 330, ảnh gốc (không /thumb/), ảnh tĩnh trong repo → giữ nguyên', () => {
    expect(cardPhotoSrc(thumb(250))).toBe(thumb(250));
    const original = 'https://upload.wikimedia.org/wikipedia/commons/1/1a/Beef_Pho.jpg';
    expect(cardPhotoSrc(original)).toBe(original);
    expect(cardPhotoSrc('/dishes/pho-0.thumb.webp')).toBe('/dishes/pho-0.thumb.webp');
  });
  it('thẻ dùng URL đã thu nhỏ', () => {
    const html = renderToStaticMarkup(
      <DiscoveryCard name="Phở" category="FOOD" thumb={thumb(960)} meta="" added={false} onOpen={() => {}} />,
    );
    expect(html).toContain('/330px-Beef_Pho.jpg');
    expect(html).not.toContain('/960px-');
  });
});
