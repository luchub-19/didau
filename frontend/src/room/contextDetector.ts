/**
 * T2.1 — Context Mismatch Detector (100% Frontend, pure module).
 *
 * Phat hien noi dung dang soan co ve nhac toi quan khac voi quan dang mo thao luan.
 * Chi goi y chuyen ngu canh mem; KHONG chan input, KHONG disable nut Gui, KHONG goi AI/BE.
 */

export interface VenueContext {
  id: string;
  name: string;
  category: string;
}

export interface ContextDetectorInput {
  text: string;
  currentVenueId: string;
  venues: readonly VenueContext[];
}

export interface ContextMismatchResult {
  matchedOtherVenues: VenueContext[];
  matchedTermsByVenue: Record<string, string[]>;
  reason: 'venue_keyword' | 'category_intent' | 'mixed' | null;
  /** True khi câu đang so sánh giữa quán hiện tại và quán khác (VD "rẻ hơn KFC", "hay là GoGi"). */
  isComparison: boolean;
  comparisonVenue: VenueContext | null;
}

const COMPARISON_PHRASES: readonly string[] = [
  'hon',
  'so voi',
  'hay la',
  'thay vi',
  'vs',
  'versus',
  'giong',
  'khac',
  'bang',
  'better than',
  'instead of',
  'compared to',
  'cheaper than',
  'closer than',
];

export interface NormalizedVenueContext extends VenueContext {
  normalizedCategory: string;
}

export interface VenueKeywordMap {
  keywordsByVenue: Map<string, Set<string>>;
  normalizedVenues: NormalizedVenueContext[];
  normalizedIntents: Record<string, string[]>;
}

export const STOPWORDS: ReadonlySet<string> = new Set([
  'quan',
  'nha',
  'hang',
  'nha hang',
  'tiem',
  'bar',
  'cafe',
  'coffee',
  'hotel',
  'the',
  'saigon',
  'hcm',
  'quan 1',
]);

const MULTI_WORD_STOPWORDS: readonly string[] = Array.from(STOPWORDS).filter((s) =>
  s.includes(' '),
);

export const CATEGORY_INTENTS: Readonly<Record<string, readonly string[]>> = {
  'vui choi': ['coi phim', 'xem phim', 'suat chieu', 've phim', 'rap', 'bap nuoc'],
  'an toi': ['mon an', 'menu', 'dat ban', 'lau', 'nuong'],
  cafe: ['ca phe', 'coffee', 'do uong', 'tra sua', 'nuoc uong'],
};

/**
 * Map enum PlaceCategory cua backend ve normalized category key trong CATEGORY_INTENTS.
 */
const CATEGORY_ENUM_ALIASES: Readonly<Record<string, string>> = {
  entertainment: 'vui choi',
  food: 'an toi',
  drink: 'cafe',
  'an trua': 'an toi',
  'tang 2': 'cafe',
};

/**
 * Chuan hoa tieng Viet:
 * 1. lowercase
 * 2. NFD + loai bo combining diacritical marks (\u0300-\u036f)
 * 3. chuyen d-gach (\u0111) thanh d
 * 4. thay ky tu khong phai [a-z0-9] thanh space
 * 5. gom whitespace va trim
 */
export function normalizeText(value: string): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCategoryKey(category: string): string {
  const norm = normalizeText(category);
  return CATEGORY_ENUM_ALIASES[norm] ?? norm;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function unique<T>(items: readonly T[]): T[] {
  return Array.from(new Set(items));
}

export function isStopword(token: string): boolean {
  return STOPWORDS.has(token);
}

/**
 * Tach token tu chuoi da normalize, loai bo cum stopword truoc de tranh sot token vo nghia.
 */
export function tokenize(normalizedName: string): string[] {
  let working = ` ${normalizedName} `;
  for (const phrase of MULTI_WORD_STOPWORDS) {
    const escaped = escapeRegExp(phrase);
    working = working.replace(new RegExp(`(^|\\s)${escaped}(?=$|\\s)`, 'g'), ' ');
  }
  return working
    .trim()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

export function hasWordBoundaryMatch(normalizedText: string, phrase: string): boolean {
  const cleanPhrase = phrase.trim().replace(/\s+/g, ' ');
  if (!normalizedText || !cleanPhrase) return false;
  const escaped = escapeRegExp(cleanPhrase);
  const pattern = new RegExp(`(^|\\s)${escaped}(?=$|\\s)`);
  return pattern.test(normalizedText);
}

/** Khoảng cách chỉnh sửa Levenshtein tối ưu để bắt lỗi gõ sát từ (VD: piza ↔ pizza, galxy ↔ galaxy). */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

/** Kiểm tra chuỗi `needle` có phải chuỗi con giữ đúng thứ tự ký tự của `haystack` không (VD: pza ∈ pizza). */
export function isOrderedSubsequence(needle: string, haystack: string): boolean {
  if (!needle || needle.length > haystack.length) return false;
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi += 1) {
    if (needle[ni] === haystack[hi]) ni += 1;
  }
  return ni === needle.length;
}

/**
 * Khớp mờ một token người dùng gõ với 1 keyword đại diện của quán:
 * - Khớp chính xác
 * - Sai chính tả nhẹ (Levenshtein ≤ 1 cho từ 4–6 ký tự, ≤ 2 cho từ ≥ 7 ký tự, cùng ký tự đầu)
 * - Tiền tố ≥ 3 ký tự của keyword dài ≥ 4 (VD: "piz" → "pizza", "gal" → "galaxy")
 * - Chuỗi con giữ đúng thứ tự ký tự (cùng ký tự đầu, chiều dài ≥ 3 và ≥ 60% keyword, VD: "pza" → "pizza")
 */
export function isFuzzyKeywordMatch(draftWord: string, keyword: string): boolean {
  if (draftWord === keyword) return true;
  if (draftWord.length < 3 || keyword.length < 4) return false;
  if (draftWord[0] !== keyword[0]) return false;

  // Tiền tố viết tắt (VD "piz" cho "pizza", "haid" cho "haidilao")
  if (keyword.startsWith(draftWord) && draftWord.length >= 3) return true;

  // Sai chính tả nhẹ (VD "piza" ↔ "pizza", "galxy" ↔ "galaxy", "starbuck" ↔ "starbucks")
  const maxDist = keyword.length >= 7 ? 2 : 1;
  if (
    draftWord.length >= 4 &&
    Math.abs(draftWord.length - keyword.length) <= maxDist &&
    levenshteinDistance(draftWord, keyword) <= maxDist
  ) {
    return true;
  }

  // Giữ đúng thứ tự ký tự (VD "pza" ↔ "pizza", "glxy" ↔ "galaxy")
  if (
    draftWord.length >= 3 &&
    draftWord.length / keyword.length >= 0.6 &&
    isOrderedSubsequence(draftWord, keyword)
  ) {
    return true;
  }

  return false;
}

/** Khớp tìm kiếm cho ô tìm quán (từ 1 ký tự trở lên: substring, ordered subsequence, hoặc typo). */
export function fuzzyMatchVenueName(query: string, venueName: string): number {
  const q = normalizeText(query);
  const name = normalizeText(venueName);
  if (!q) return 1;
  if (name === q) return 100;
  if (name.startsWith(q)) return 90;
  if (name.includes(q)) return 75;

  const qWords = q.split(/\s+/).filter(Boolean);
  const nameWords = name.split(/\s+/).filter(Boolean);

  // Mọi từ người dùng gõ khớp tiền tố / sai chính tả / thứ tự ký tự với một từ trong tên quán
  if (
    qWords.every((qw) =>
      nameWords.some(
        (nw) =>
          nw.startsWith(qw) ||
          nw.includes(qw) ||
          isFuzzyKeywordMatch(qw, nw) ||
          (qw.length >= 2 && isOrderedSubsequence(qw, nw)),
      ),
    )
  ) {
    return 60;
  }

  // Toàn bộ chuỗi gõ giữ đúng thứ tự ký tự trong tên quán (bỏ khoảng trắng)
  const compactQ = q.replace(/\s+/g, '');
  const compactName = name.replace(/\s+/g, '');
  if (isOrderedSubsequence(compactQ, compactName)) {
    return 40;
  }

  return 0;
}

export function normalizeCategoryIntents(
  intents: Readonly<Record<string, readonly string[]>>,
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [cat, phrases] of Object.entries(intents)) {
    const normCat = normalizeCategoryKey(cat);
    const normPhrases = unique(phrases.map(normalizeText).filter(Boolean));
    out[normCat] = unique([...(out[normCat] ?? []), ...normPhrases]);
  }
  return out;
}

export function emptyMismatchResult(): ContextMismatchResult {
  return {
    matchedOtherVenues: [],
    matchedTermsByVenue: {},
    reason: null,
    isComparison: false,
    comparisonVenue: null,
  };
}

/**
 * Build Keyword Map 1 lan khi danh sach quan cua phong thay doi (khong goi moi keystroke).
 */
export function buildVenueKeywordMap(venues: readonly VenueContext[]): VenueKeywordMap {
  const candidatesByVenue = new Map<string, Set<string>>();
  const tokenToVenueIds = new Map<string, Set<string>>();

  for (const venue of venues) {
    const normalizedName = normalizeText(venue.name);
    const tokens = unique(
      tokenize(normalizedName)
        .filter((token) => token.length >= 3)
        .filter((token) => !isStopword(token)),
    );

    candidatesByVenue.set(venue.id, new Set(tokens));

    for (const token of tokens) {
      let owners = tokenToVenueIds.get(token);
      if (!owners) {
        owners = new Set<string>();
        tokenToVenueIds.set(token, owners);
      }
      owners.add(venue.id);
    }
  }

  // Cross-venue deduplication: token xuat hien o >= 2 quan bi loai khoi tat ca
  const keywordsByVenue = new Map<string, Set<string>>();
  for (const [venueId, tokens] of candidatesByVenue) {
    const uniqueRepresentativeTokens = new Set<string>();
    for (const token of tokens) {
      const owners = tokenToVenueIds.get(token);
      if (owners && owners.size === 1) {
        uniqueRepresentativeTokens.add(token);
      }
    }
    keywordsByVenue.set(venueId, uniqueRepresentativeTokens);
  }

  const normalizedVenues: NormalizedVenueContext[] = venues.map((venue) => ({
    ...venue,
    normalizedCategory: normalizeCategoryKey(venue.category),
  }));

  return {
    keywordsByVenue,
    normalizedVenues,
    normalizedIntents: normalizeCategoryIntents(CATEGORY_INTENTS),
  };
}

/**
 * Phat hien mismatch giua draft dang go va quan dang mo thao luan.
 */
export function detectContextMismatch(
  text: string,
  currentVenueId: string,
  keywordMap: VenueKeywordMap,
): ContextMismatchResult {
  const normalizedDraft = normalizeText(text);
  if (!normalizedDraft) return emptyMismatchResult();

  const currentVenue = keywordMap.normalizedVenues.find((v) => v.id === currentVenueId);
  if (!currentVenue) return emptyMismatchResult();

  const matchedIds = new Set<string>();
  const matchedTermsByVenue: Record<string, string[]> = {};
  let matchedVenueKeyword = false;
  let matchedCategoryIntent = false;

  // A. Match unique venue keywords cua quan khac (hỗ trợ cả viết tắt & sai chính tả sát từ như piza → pizza)
  const draftWords = normalizedDraft.split(/\s+/).filter(Boolean);
  for (const venue of keywordMap.normalizedVenues) {
    if (venue.id === currentVenueId) continue;

    const matchedTerms: string[] = [];
    const keywords = keywordMap.keywordsByVenue.get(venue.id);
    if (keywords) {
      for (const keyword of keywords) {
        if (
          hasWordBoundaryMatch(normalizedDraft, keyword) ||
          draftWords.some((w) => isFuzzyKeywordMatch(w, keyword))
        ) {
          matchedTerms.push(keyword);
        }
      }
    }

    if (matchedTerms.length > 0) {
      matchedIds.add(venue.id);
      matchedTermsByVenue[venue.id] = unique(matchedTerms);
      matchedVenueKeyword = true;
    }
  }

  // B. Match Category Intent (chi kich hoat khi category khac quan hien tai)
  for (const [intentCategory, phrases] of Object.entries(keywordMap.normalizedIntents)) {
    if (currentVenue.normalizedCategory === intentCategory) continue;

    const matchedPhrases = phrases.filter((phrase) =>
      hasWordBoundaryMatch(normalizedDraft, phrase),
    );
    if (matchedPhrases.length === 0) continue;

    const otherVenuesInCategory = keywordMap.normalizedVenues.filter(
      (v) => v.id !== currentVenueId && v.normalizedCategory === intentCategory,
    );

    for (const venue of otherVenuesInCategory) {
      matchedIds.add(venue.id);
      matchedTermsByVenue[venue.id] = unique([
        ...(matchedTermsByVenue[venue.id] ?? []),
        ...matchedPhrases,
      ]);
      matchedCategoryIntent = true;
    }
  }

  // C. Giu thu tu on dinh theo danh sach quan trong phong
  const matchedOtherVenues: VenueContext[] = keywordMap.normalizedVenues
    .filter((v) => matchedIds.has(v.id))
    .map(({ id, name, category }) => ({ id, name, category }));

  let reason: ContextMismatchResult['reason'] = null;
  if (matchedVenueKeyword && matchedCategoryIntent) reason = 'mixed';
  else if (matchedVenueKeyword) reason = 'venue_keyword';
  else if (matchedCategoryIntent) reason = 'category_intent';

  // Nếu người dùng chủ động gõ #TênQuán thì xem như mention chủ đích, không báo nhầm
  const hasExplicitHashMention = /#\S+/.test(text);
  const hasComparisonCue =
    matchedOtherVenues.length > 0 &&
    COMPARISON_PHRASES.some((phrase) => hasWordBoundaryMatch(normalizedDraft, phrase));

  if (hasExplicitHashMention && !hasComparisonCue) {
    return emptyMismatchResult();
  }

  return {
    matchedOtherVenues,
    matchedTermsByVenue,
    reason,
    isComparison: hasComparisonCue,
    comparisonVenue: hasComparisonCue ? (matchedOtherVenues[0] ?? null) : null,
  };
}
