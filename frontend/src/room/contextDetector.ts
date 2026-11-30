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
}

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

  // A. Match unique venue keywords cua quan khac
  for (const venue of keywordMap.normalizedVenues) {
    if (venue.id === currentVenueId) continue;

    const matchedTerms: string[] = [];
    const keywords = keywordMap.keywordsByVenue.get(venue.id);
    if (keywords) {
      for (const keyword of keywords) {
        if (hasWordBoundaryMatch(normalizedDraft, keyword)) {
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

  return {
    matchedOtherVenues,
    matchedTermsByVenue,
    reason,
  };
}
