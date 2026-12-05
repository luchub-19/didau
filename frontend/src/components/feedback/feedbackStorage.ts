export const FEEDBACK_SUBMITTED_KEY = 'tripper_product_feedback_submitted_v1';
export const FEEDBACK_ENTRIES_KEY = 'tripper_product_feedback_entries_v1';
export const FEEDBACK_CONTEXT_KEY = 'tripper_feedback_context_v1';
export const FEEDBACK_REOPEN_EXPORT_KEY = 'tripper_reopen_export_v1';

export interface ProductFeedbackEntry {
  roomId: string;
  roomTitle?: string;
  rating: number;
  friendliness: string;
  clarity: string;
  favoriteFeatures: string[];
  recommend: string;
  comment: string;
  answers?: Record<string, string | number | string[]>;
  lang: 'vi' | 'en';
  submittedAt: string;
}

export interface FeedbackNavigationContext {
  roomId: string;
  roomCode?: string;
  roomTitle?: string;
  returnPath: string;
  stopsCount: number;
  totalTravelMin: number;
}

export function hasSubmittedProductFeedback(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(FEEDBACK_SUBMITTED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveProductFeedback(entry: ProductFeedbackEntry): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(FEEDBACK_ENTRIES_KEY);
    const prev: ProductFeedbackEntry[] = raw ? (JSON.parse(raw) as ProductFeedbackEntry[]) : [];
    const next = [...prev, entry].slice(-50);
    window.localStorage.setItem(FEEDBACK_ENTRIES_KEY, JSON.stringify(next));
    window.localStorage.setItem(FEEDBACK_SUBMITTED_KEY, '1');
  } catch {
    // ignore storage quota errors
  }
}

export function saveFeedbackContext(ctx: FeedbackNavigationContext): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(FEEDBACK_CONTEXT_KEY, JSON.stringify(ctx));
  } catch {
    // ignore
  }
}

export function readFeedbackContext(): FeedbackNavigationContext | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(FEEDBACK_CONTEXT_KEY);
    return raw ? (JSON.parse(raw) as FeedbackNavigationContext) : null;
  } catch {
    return null;
  }
}

export function markReopenExport(roomId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(FEEDBACK_REOPEN_EXPORT_KEY, roomId);
  } catch {
    // ignore
  }
}

export function consumeReopenExport(roomId: string): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const val = window.sessionStorage.getItem(FEEDBACK_REOPEN_EXPORT_KEY);
    if (val === roomId) {
      window.sessionStorage.removeItem(FEEDBACK_REOPEN_EXPORT_KEY);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
