// Vị trí của quán người dùng tự thêm (T4.2): từ link bản đồ, từ địa chỉ (Nominatim) hoặc ghim trên bản đồ.

export type PlaceLocationVia = 'link' | 'address' | 'pin';

export interface PlaceLocation {
  lat: number;
  lng: number;
  via: PlaceLocationVia;
  /** Địa chỉ đầy đủ khi chọn từ kết quả tìm địa chỉ. */
  address: string | null;
}

export function looksLikeUrl(text: string): boolean {
  return /^https?:\/\/\S+$/i.test(text.trim());
}

/** Tên quán dự phòng khi dán link không đọc được tên: tên miền (hành vi cũ của form). */
export function domainOf(url: string): string {
  return url.trim().replace(/^https?:\/\//i, '').split('/')[0] || url.trim();
}

export function formatCoords(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

/** Địa chỉ Nominatim rất dài ("…, Quận 1, Thành phố Hồ Chí Minh, 700000, Việt Nam"): bỏ mã bưu chính + nước. */
export function shortNominatimAddress(address: string): string {
  const parts = address
    .split(',')
    .map((p) => p.trim())
    .filter((p) => p && !/^\d{5,6}$/.test(p) && !/^Vi(?:\u1EC7|e)t ?Nam$/i.test(p));
  return parts.join(', ');
}
