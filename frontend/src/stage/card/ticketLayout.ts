// Kích thước & khung bản đồ của thẻ "vé đi chơi" (docs/EXPORT-CARD.md). Tách riêng để `routeMapSnapshot`,
// `exportCard` và `TripCard` dùng chung mà không import vòng.
import { MAX_STOPS, type CardFormat } from './ticketCopy';

/** Kích thước dựng (CSS px); xuất ×2 = 1080×1350 (chat) / 1080×1920 (story). */
export const CARD_SIZE: Record<CardFormat, { width: number; height: number }> = {
  post: { width: 540, height: 675 },
  story: { width: 540, height: 960 },
};

/** Vị trí đường xé (tính từ mép trên của tấm vé). */
export const PERF_Y: Record<CardFormat, number> = { post: 286, story: 262 };

export interface MapPadding {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface MapSpec {
  width: number;
  height: number;
  /** Lề khi `fitBounds`: góc trên-phải chừa chỗ cho con dấu nên lề lớn hơn. */
  padding: MapPadding;
}

/** Khung bản đồ theo khung ảnh; `multi` = có ≥ 2 điểm (sơ đồ tuyến), ngược lại là bản đồ quanh một quán. */
export function mapSpec(format: CardFormat, multi: boolean): MapSpec {
  if (format === 'story') {
    // Một điểm: cuống story còn nhiều chỗ → bản đồ cao hơn cho đỡ trống
    return { width: 324, height: multi ? 124 : 210, padding: { top: 46, right: 84, bottom: 14, left: 24 } };
  }
  return multi
    ? { width: 168, height: 124, padding: { top: 48, right: 60, bottom: 14, left: 16 } }
    : { width: 284, height: 150, padding: { top: 24, right: 24, bottom: 24, left: 24 } };
}

/** Cỡ tiêu đề theo độ dài: ngắn thì to một dòng; dài thì nhỏ lại, 2 dòng và (khung chat) bỏ dải phố để chừa chỗ. */
export function titleStyle(title: string, format: CardFormat): { size: number; lines: number; band: boolean } {
  const n = [...title].length;
  if (format === 'story') {
    if (n <= 24) return { size: 32, lines: 1, band: false };
    if (n <= 30) return { size: 27, lines: 1, band: false };
    // Story dư chỗ ở cuống: tiêu đề dài xuống 2 dòng, đường xé dịch xuống `STORY_TITLE_EXTRA`
    return { size: 24, lines: 2, band: false };
  }
  if (n <= 28) return { size: 27, lines: 1, band: true };
  return { size: 21, lines: 2, band: false };
}

/** Story: tiêu đề 2 dòng đẩy đường xé xuống thêm chừng này (px). */
export const STORY_TITLE_EXTRA = 30;

/** Số điểm hiện trên vé: story có tiêu đề 2 dòng bớt 1 điểm cho khỏi tràn. Modal dùng cùng hàm để ghim bản đồ khớp danh sách. */
export function maxStopsFor(format: CardFormat, title: string): number {
  return MAX_STOPS[format] - (format === 'story' && titleStyle(title, format).lines === 2 ? 1 : 0);
}
