// T4.2: vị trí của quán tự thêm — helper, API giả (MSW), store ghim, ô Vị trí trong form.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import { server } from '../mocks/server';
import { resetMockDb } from '../mocks/handlers';
import { tokenStorage } from '../services/storage/tokenStorage';
import { mockRoom, MOCK_HOST_TOKEN } from '../mocks/mockData';
import { locateApi } from '../services/api/locateApi';
import { usePinPickStore } from '../store/usePinPickStore';
import { domainOf, formatCoords, looksLikeUrl, shortNominatimAddress } from '../room/placeLocation';
import { LocationField } from '../components/places/LocationField';
import { PinPickOverlay } from '../components/map/PinPickOverlay';
import { PlaceForm } from '../components/places';

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});
afterEach(() => {
  server.resetHandlers();
  resetMockDb();
  usePinPickStore.setState({ active: false, owner: null, initial: null, result: null });
});
afterAll(() => {
  server.close();
});

describe('placeLocation helpers', () => {
  it('nhận link http(s), không nhận tên quán', () => {
    expect(looksLikeUrl('https://maps.app.goo.gl/abc')).toBe(true);
    expect(looksLikeUrl('  http://x.vn/a ')).toBe(true);
    expect(looksLikeUrl('Cơm tấm Ba Ghiền')).toBe(false);
    expect(looksLikeUrl('https://x.vn/a b')).toBe(false);
  });

  it('domainOf giữ hành vi cũ khi link không có tên quán', () => {
    expect(domainOf('https://shopeefood.vn/ho-chi-minh/abc')).toBe('shopeefood.vn');
  });

  it('formatCoords 5 chữ số thập phân', () => {
    expect(formatCoords(10.7769, 106.7009)).toBe('10.77690, 106.70090');
  });

  it('shortNominatimAddress bỏ mã bưu chính và tên nước', () => {
    expect(
      shortNominatimAddress('12 Lê Lợi, Phường Bến Nghé, Quận 1, Thành phố Hồ Chí Minh, 700000, Việt Nam'),
    ).toBe('12 Lê Lợi, Phường Bến Nghé, Quận 1, Thành phố Hồ Chí Minh');
  });
});

describe('locateApi (MSW)', () => {
  it('tìm địa chỉ trả ứng viên, "khongco" trả rỗng', async () => {
    tokenStorage.setToken(MOCK_HOST_TOKEN);
    const found = await locateApi.searchAddress(mockRoom.id, '12 Lê Lợi', 'HCM');
    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({ latitude: 10.7769, longitude: 106.7009 });
    expect(await locateApi.searchAddress(mockRoom.id, 'khongco gi het')).toEqual([]);
  });

  it('đọc link Google dài lấy ghim + tên quán', async () => {
    tokenStorage.setToken(MOCK_HOST_TOKEN);
    const r = await locateApi.resolveLink(
      mockRoom.id,
      'https://www.google.com/maps/place/Qu%C3%A1n+A/@10.7,106.6,17z/data=!3d10.7951!4d106.6812',
    );
    expect(r).toEqual({ latitude: 10.7951, longitude: 106.6812, name: 'Quán A' });
  });

  it('link không có toạ độ ⇒ lat/lng null', async () => {
    tokenStorage.setToken(MOCK_HOST_TOKEN);
    const r = await locateApi.resolveLink(mockRoom.id, 'https://shopeefood.vn/ho-chi-minh/abc');
    expect(r.latitude).toBeNull();
    expect(r.longitude).toBeNull();
  });
});

describe('usePinPickStore', () => {
  it('start → confirm → consume một lần', () => {
    const s = usePinPickStore.getState();
    s.start({ lat: 1, lng: 2 });
    expect(usePinPickStore.getState()).toMatchObject({ active: true, initial: { lat: 1, lng: 2 } });
    usePinPickStore.getState().confirm({ lat: 10.5, lng: 106.5 });
    expect(usePinPickStore.getState().active).toBe(false);
    expect(usePinPickStore.getState().consume()).toEqual({ lat: 10.5, lng: 106.5 });
    expect(usePinPickStore.getState().consume()).toBeNull();
  });

  it('cancel không để lại kết quả', () => {
    usePinPickStore.getState().start();
    usePinPickStore.getState().cancel();
    expect(usePinPickStore.getState()).toMatchObject({ active: false, owner: null, result: null });
  });

  it('owner origin và place tách biệt khi consume', () => {
    usePinPickStore.getState().start(null, 'origin');
    usePinPickStore.getState().confirm({ lat: 10.77, lng: 106.69 });
    expect(usePinPickStore.getState().consume('place')).toBeNull();
    expect(usePinPickStore.getState().consume('origin')).toEqual({ lat: 10.77, lng: 106.69 });
    expect(usePinPickStore.getState().consume('origin')).toBeNull();
  });

  it('PinPickOverlay ở chế độ origin render con trỏ giữa màn hình và popup bấm OK', () => {
    const fakeMap = { jumpTo: () => {}, getZoom: () => 14, getCenter: () => ({ lat: 10.77, lng: 106.7 }) };
    const html = renderToStaticMarkup(
      <PinPickOverlay
        map={fakeMap as never}
        mapError={false}
        source={{ active: true, owner: 'origin', initial: null }}
      />,
    );
    expect(html).toContain('data-testid="origin-pin-crosshair"');
    expect(html).toContain('data-testid="origin-pin-popup"');
    expect(html).toContain('data-testid="pin-pick-confirm"');
    expect(html).toContain('OK');
  });
});

describe('LocationField', () => {
  const base = { roomId: mockRoom.id, city: 'HCM', onChange: () => {}, onPickOnMap: () => {} };

  it('chưa có vị trí: ô tìm địa chỉ + nút ghim + gợi ý', () => {
    const html = renderToStaticMarkup(<LocationField {...base} location={null} />);
    expect(html).toContain('Vị trí quán');
    expect(html).toContain('Tìm theo địa chỉ');
    expect(html).toContain('Ghim trên bản đồ');
    expect(html).toContain('Tìm theo địa chỉ hoặc ghim trực tiếp trên bản đồ.');
    expect(html).not.toContain('data-testid="place-location-chosen"');
  });

  it('đã có vị trí: hiện địa chỉ + toạ độ + Ghim lại/Đổi', () => {
    const html = renderToStaticMarkup(
      <LocationField
        {...base}
        location={{ lat: 10.7769, lng: 106.7009, via: 'address', address: '12 Lê Lợi, Quận 1' }}
      />,
    );
    expect(html).toContain('data-testid="place-location-chosen"');
    expect(html).toContain('12 Lê Lợi, Quận 1');
    expect(html).toContain('10.77690, 106.70090');
    expect(html).toContain('Ghim lại');
    expect(html).toContain('Đổi vị trí');
    expect(html).not.toContain('Tìm theo địa chỉ');
  });

  it('ghim trên bản đồ không có địa chỉ: hiện "Đã ghim trên bản đồ"', () => {
    const html = renderToStaticMarkup(
      <LocationField {...base} location={{ lat: 10.8, lng: 106.7, via: 'pin', address: null }} />,
    );
    expect(html).toContain('Đã ghim trên bản đồ');
  });

  it('lỗi bắt buộc hiện thay gợi ý', () => {
    const html = renderToStaticMarkup(
      <LocationField {...base} location={null} error="Chọn vị trí quán để nhóm tính được đường đi." />,
    );
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('Dán link Google Maps vào ô tên');
  });
});

describe('PlaceForm (T4.2)', () => {
  it('form có ô Vị trí bắt buộc', () => {
    const html = renderToStaticMarkup(<PlaceForm isOpen={true} onClose={() => {}} roomId={mockRoom.id} />);
    expect(html).toContain('data-testid="place-location"');
    expect(html).toContain('Vị trí quán');
  });
});
