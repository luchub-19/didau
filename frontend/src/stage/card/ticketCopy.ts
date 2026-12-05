// Chữ và số liệu thuần cho thẻ "vé đi chơi" (docs/EXPORT-CARD.md): câu chơi chữ, ghế hành khách, ngày ngắn,
// giờ lớn, số chặng. Hàm thuần — nhận `t` + `lang` nên test được không cần DOM.
import type { TFunction } from 'i18next';
import type { Member, PlaceCategory, RoomStatus } from '../../types';
import { formatTime } from '../../i18n/format';
import type { Language } from '../../i18n/useLanguage';

/** Hai khung ảnh xuất: chat (4:5) và story (9:16). */
export type CardFormat = 'post' | 'story';

/** Các biến thể của ô HẠNG; chọn theo mã phòng. */
const CLASS_KEYS = [
  'export.ticket.class_0',
  'export.ticket.class_1',
  'export.ticket.class_2',
  'export.ticket.class_3',
] as const;
export const CLASS_VARIANTS = CLASS_KEYS.length;

/** Ô HÀNH LÝ theo loại quán đầu tiên. */
const BAG_KEYS = {
  FOOD: 'export.ticket.bag.FOOD',
  DRINK: 'export.ticket.bag.DRINK',
  ENTERTAINMENT: 'export.ticket.bag.ENTERTAINMENT',
  SIGHTSEEING: 'export.ticket.bag.SIGHTSEEING',
  SHOPPING: 'export.ticket.bag.SHOPPING',
  ACCOMMODATION: 'export.ticket.bag.ACCOMMODATION',
  OTHER: 'export.ticket.bag.OTHER',
} as const satisfies Record<PlaceCategory, string>;
/** Câu chơi chữ dài hơn mức này sẽ đè con dấu ở góc phải → cắt bớt. */
export const MAX_PUN_CHARS = 12;
/** Ghế xếp 3 ghế một hàng: A1 A2 A3 B1 … */
const SEATS_PER_ROW = 3;

/** Băm FNV-1a 32 bit: cùng mã phòng luôn ra cùng câu (ảnh xuất lại không đổi chữ). */
export function hashCode(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Chọn chỉ số 0..n-1 theo mã phòng + "muối" (mỗi ô một muối để các ô không cùng nhịp). */
export function pickVariant(code: string, salt: string, n: number): number {
  if (n <= 1) return 0;
  return hashCode(`${salt}:${code}`) % n;
}

/** Cắt chuỗi về tối đa `max` ký tự, thêm "…" khi bị cắt. */
export function clip(text: string, max = MAX_PUN_CHARS): string {
  const s = text.trim();
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/** Nhãn ghế thứ `i` (0-based): A1, A2, A3, B1… */
export function seatLabel(i: number): string {
  const row = String.fromCharCode(65 + Math.floor(i / SEATS_PER_ROW));
  return `${row}${(i % SEATS_PER_ROW) + 1}`;
}

export type Passenger = Pick<Member, 'id' | 'nickname' | 'avatar_url'> & {
  role?: Member['role'];
  joined_at?: string;
  is_active?: boolean;
};

/** Hành khách theo thứ tự vào phòng (ghế A1 = người vào sớm nhất); bỏ người đã rời phòng. */
export function orderPassengers<T extends Passenger>(members: readonly T[]): T[] {
  return members
    .filter((m) => m.is_active !== false)
    .map((m, i) => ({ m, i }))
    .sort((a, b) => (a.m.joined_at ?? '').localeCompare(b.m.joined_at ?? '') || a.i - b.i)
    .map(({ m }) => m);
}

/** Phòng đã chốt (FINALIZED trở đi) → dấu "ĐÃ CHỐT"; còn lại "BẢN NHÁP". */
export function isFinalStatus(status: RoomStatus | undefined | null): boolean {
  return status === 'FINALIZED' || status === 'COMPLETED' || status === 'ARCHIVED';
}

function parseDate(eventDate: string | undefined): Date | null {
  const m = eventDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return isNaN(d.getTime()) ? null : d;
}

const VI_WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const p2 = (n: number) => String(n).padStart(2, '0');

/** Ô NGÀY: "T7 · 12/12" / "Sat · Dec 12"; lỗi → ''. */
export function ticketDate(eventDate: string | undefined, lang: Language): string {
  const d = parseDate(eventDate);
  if (!d) return '';
  if (lang === 'en') {
    const wd = new Intl.DateTimeFormat('en-US', { weekday: 'short' }).format(d);
    const md = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric' }).format(d);
    return `${wd} · ${md}`;
  }
  return `${VI_WEEKDAY[d.getDay()]} · ${p2(d.getDate())}/${p2(d.getMonth() + 1)}`;
}

/** Ngày trên con dấu: "12·12·2026"; lỗi → ''. */
export function stampDate(eventDate: string | undefined): string {
  const d = parseDate(eventDate);
  if (!d) return '';
  return `${p2(d.getDate())}·${p2(d.getMonth() + 1)}·${d.getFullYear()}`;
}

/** Giờ cỡ lớn tách phần chính và hậu tố: "19:30" / "7:30" + "PM" (hậu tố in nhỏ để vừa khung). */
export function bigTime(minute: number, lang: Language): { main: string; suffix: string } {
  const text = formatTime(minute, lang);
  const m = text.match(/^(.*?)\s*([AP]M)$/i);
  return m ? { main: m[1], suffix: m[2].toUpperCase() } : { main: text, suffix: '' };
}

export interface TicketPuns {
  gate: string;
  cls: string;
  bag: string;
}

/** Ba ô chơi chữ: CỔNG = nhà trưởng đoàn, HẠNG = xoay theo mã phòng, HÀNH LÝ = theo loại quán đầu tiên. */
export function ticketPuns(
  input: { code: string; hostName?: string | null; firstCategory?: PlaceCategory | null },
  t: TFunction,
): TicketPuns {
  const host = input.hostName?.trim();
  const gate = host
    ? clip(t('export.ticket.gateHome', { name: host }))
    : t('export.ticket.gateNumber', { n: (hashCode(input.code) % 9) + 1 });
  const cls = t(CLASS_KEYS[pickVariant(input.code, 'class', CLASS_VARIANTS)]);
  const bag = t(BAG_KEYS[input.firstCategory ?? 'OTHER'] ?? BAG_KEYS.OTHER);
  return { gate, cls: clip(cls), bag: clip(bag) };
}

/** Mật độ danh sách điểm theo số điểm hiển thị, để vé không tràn khung. */
export type StopDensity = 'full' | 'compact' | 'tight';

/** Số điểm tối đa trên từng khung (còn lại thành "+N điểm nữa"). */
export const MAX_STOPS: Record<CardFormat, number> = { post: 5, story: 5 };

/** ≤3 điểm: đủ địa chỉ + ghi chú; 4: bỏ ghi chú; 5: chỉ giờ + tên. */
export function stopDensity(count: number): StopDensity {
  if (count <= 3) return 'full';
  if (count === 4) return 'compact';
  return 'tight';
}
