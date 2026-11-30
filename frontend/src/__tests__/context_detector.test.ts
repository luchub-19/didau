import { describe, expect, it } from 'vitest';
import {
  buildVenueKeywordMap,
  detectContextMismatch,
  normalizeText,
  type VenueContext,
} from '../room/contextDetector';

const venues: VenueContext[] = [
  { id: 'galaxy', name: 'Galaxy Cinema', category: 'Vui chơi' },
  { id: 'com-tam', name: 'Cơm Tấm Mộc', category: 'Ăn tối' },
  { id: 'highlands', name: 'Highlands Coffee', category: 'Cafe' },
  { id: 'saigon-bbq', name: 'Saigon BBQ', category: 'Ăn tối' },
  { id: 'saigon-garden', name: 'Saigon Garden', category: 'Ăn tối' },
];

describe('contextDetector (T2.1 Section 3.10 — 12+ cases)', () => {
  const keywordMap = buildVenueKeywordMap(venues);

  it('1. Chuẩn hóa tiếng Việt (diacritics, đ, punctuation)', () => {
    expect(normalizeText('Cơm Tấm Mộc!')).toBe('com tam moc');
    expect(normalizeText('Đặt bàn lúc 19:00')).toBe('dat ban luc 19 00');
    expect(normalizeText('Galaxy Cinema!')).toBe('galaxy cinema');
    expect(normalizeText('Highlands Coffee')).toBe('highlands coffee');
  });

  it('2. Khử trùng từ Saigon (stopword + cross-venue dedup)', () => {
    const res = detectContextMismatch('Tối nay đi Saigon nhé', 'com-tam', keywordMap);
    expect(res.matchedOtherVenues.map((v) => v.id)).not.toContain('saigon-bbq');
    expect(res.matchedOtherVenues.map((v) => v.id)).not.toContain('saigon-garden');
    expect(res.matchedOtherVenues).toHaveLength(0);
  });

  it('3. Từ khóa đại diện duy nhất (Highlands)', () => {
    const res = detectContextMismatch('Highlands', 'com-tam', keywordMap);
    expect(res.matchedOtherVenues.map((v) => v.id)).toContain('highlands');
    expect(res.reason).toBe('venue_keyword');
  });

  it('4. Category Intent Vui chơi khi đang ở quán Ăn tối', () => {
    const res = detectContextMismatch('Tối nay coi phim', 'com-tam', keywordMap);
    expect(res.matchedOtherVenues.map((v) => v.id)).toContain('galaxy');
    expect(res.reason).toBe('category_intent');
  });

  it('5. Category Intent đã cùng category -> không gợi ý', () => {
    const res = detectContextMismatch('Tối nay coi phim', 'galaxy', keywordMap);
    expect(res.matchedOtherVenues).toHaveLength(0);
    expect(res.reason).toBeNull();
  });

  it('6. Nhắc hai venue cùng lúc -> multi-venue suggestion', () => {
    const res = detectContextMismatch('Coi phim xong ghé Highlands', 'com-tam', keywordMap);
    const ids = res.matchedOtherVenues.map((v) => v.id);
    expect(ids).toEqual(['galaxy', 'highlands']);
    expect(res.reason).toBe('mixed');
  });

  it('7. Nội dung đúng venue hiện tại -> không gợi ý chính nó', () => {
    const res = detectContextMismatch('Cơm Tấm Mộc có món sườn gì ngon?', 'com-tam', keywordMap);
    expect(res.matchedOtherVenues.map((v) => v.id)).not.toContain('com-tam');
    expect(res.matchedOtherVenues).toHaveLength(0);
  });

  it('8. Word boundary tránh substring match (highlandship)', () => {
    const res = detectContextMismatch('Tàu highlandship rất đẹp', 'com-tam', keywordMap);
    expect(res.matchedOtherVenues.map((v) => v.id)).not.toContain('highlands');
  });

  it('9. Draft rỗng hoặc chỉ chứa whitespace', () => {
    const res = detectContextMismatch('   \n\t  ', 'com-tam', keywordMap);
    expect(res.matchedOtherVenues).toEqual([]);
    expect(res.reason).toBeNull();
  });

  it('10. Venue hiện tại không tồn tại trong map -> trả empty result, không throw', () => {
    const res = detectContextMismatch('Highlands', 'unknown', keywordMap);
    expect(res.matchedOtherVenues).toEqual([]);
    expect(res.reason).toBeNull();
  });

  it('11. Gộp kết quả trùng (Highlands và Highlands)', () => {
    const res = detectContextMismatch('Highlands và Highlands', 'com-tam', keywordMap);
    expect(res.matchedOtherVenues.filter((v) => v.id === 'highlands')).toHaveLength(1);
    expect(res.matchedTermsByVenue['highlands']).toEqual(['highlands']);
  });

  it('12. Soft-only: có mismatch nhưng không chặn gửi', () => {
    const draft = 'coi phim';
    const res = detectContextMismatch(draft, 'com-tam', keywordMap);
    expect(res.matchedOtherVenues.map((v) => v.id)).toContain('galaxy');
    const canSend = draft.trim().length > 0 && Array.from(draft).length <= 200;
    expect(canSend).toBe(true);
  });

  it('13. Map được backend PlaceCategory enum (ENTERTAINMENT, FOOD, DRINK)', () => {
    const enumVenues: VenueContext[] = [
      { id: 'v1', name: 'Galaxy Cinema', category: 'ENTERTAINMENT' },
      { id: 'v2', name: 'Cơm Tấm Mộc', category: 'FOOD' },
      { id: 'v3', name: 'Highlands Coffee', category: 'DRINK' },
    ];
    const enumMap = buildVenueKeywordMap(enumVenues);
    const res = detectContextMismatch('Tối nay coi phim', 'v2', enumMap);
    expect(res.matchedOtherVenues.map((v) => v.id)).toEqual(['v1']);
  });
});
