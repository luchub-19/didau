// Suy thành phố (HCM/HN) từ toạ độ bằng khung chữ nhật thô — đủ để chọn khu vực dữ liệu quán, không dùng để định vị chính xác.
export type CityGuess = 'HCM' | 'HN';

export interface LatLngBox {
  city: CityGuess;
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface BoundsLike {
  west: number;
  south: number;
  east: number;
  north: number;
}

const BOXES: readonly LatLngBox[] = [
  { city: 'HCM', minLat: 10.3, maxLat: 11.2, minLng: 106.3, maxLng: 107.1 },
  { city: 'HN', minLat: 20.7, maxLat: 21.4, minLng: 105.5, maxLng: 106.2 },
];

// Vùng đệm an toàn (+0.25° ≈ 28 km mỗi cạnh quanh snapshot HCM/HN):
// Hễ khung nhìn chạm dù chỉ một góc vùng này thì ẩn POI nền ngay lập tức để 0% trùng quán.
const SNAPSHOT_BUFFER_DEG = 0.25;
export const SNAPSHOT_SAFE_REGIONS: readonly LatLngBox[] = BOXES.map((b) => ({
  city: b.city,
  minLat: b.minLat - SNAPSHOT_BUFFER_DEG,
  maxLat: b.maxLat + SNAPSHOT_BUFFER_DEG,
  minLng: b.minLng - SNAPSHOT_BUFFER_DEG,
  maxLng: b.maxLng + SNAPSHOT_BUFFER_DEG,
}));

/** `null` khi toạ độ ngoài cả hai khung → nơi gọi biết người dùng ở tỉnh thành khác. */
export function cityFromCoords(lat: number, lng: number): CityGuess | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const hit = BOXES.find((b) => lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng);
  return hit ? hit.city : null;
}

/**
 * Kiểm tra khung nhìn bản đồ hiện tại có giao với vùng an toàn snapshot HCM/HN hay không.
 * Trả về `'HCM' | 'HN'` ngay khi bất kỳ phần nào của viewport chạm vùng đệm; `null` CHỈ khi toàn bộ viewport nằm ngoài hẳn.
 */
export function viewportSnapshotRegion(bounds: BoundsLike): CityGuess | null {
  if (
    !Number.isFinite(bounds.west) ||
    !Number.isFinite(bounds.south) ||
    !Number.isFinite(bounds.east) ||
    !Number.isFinite(bounds.north)
  ) {
    return null;
  }
  const hit = SNAPSHOT_SAFE_REGIONS.find(
    (r) =>
      !(
        bounds.east < r.minLng ||
        bounds.west > r.maxLng ||
        bounds.north < r.minLat ||
        bounds.south > r.maxLat
      ),
  );
  return hit ? hit.city : null;
}
