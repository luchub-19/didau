import { create } from 'zustand';
import i18n from '../i18n';
import {
  historyApi,
  type HistoryActionType,
  type HistoryEntry,
} from '../services/api/historyApi';

const isMockMode = import.meta.env.VITE_ENABLE_MOCK === 'true';

const STORAGE_PREFIX = 'tripper.room.history.v1.';
const MAX_ENTRIES = 120;

export interface RecordHistoryInput {
  actionType: HistoryActionType;
  summary: string;
  details?: Record<string, unknown>;
  actorNickname: string;
  actorAvatarUrl?: string | null;
  memberId?: string | null;
}

interface HistoryState {
  roomId: string | null;
  entries: HistoryEntry[];
  isLoading: boolean;

  fetchHistory: (roomId: string) => Promise<void>;
  recordAction: (roomId: string, input: RecordHistoryInput) => Promise<void>;
  receiveRealtimeEntry: (entry: HistoryEntry) => void;
  reset: () => void;
}

function readCached(roomId: string): HistoryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${STORAGE_PREFIX}${roomId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

function writeCached(roomId: string, entries: HistoryEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${STORAGE_PREFIX}${roomId}`,
      JSON.stringify(entries.slice(0, MAX_ENTRIES)),
    );
  } catch {
    // Ignore storage quota restrictions
  }
}

function makeTempId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `local-${crypto.randomUUID()}`;
  }
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function mergeEntries(primary: readonly HistoryEntry[], secondary: readonly HistoryEntry[]): HistoryEntry[] {
  const seenIds = new Set<string>();
  const out: HistoryEntry[] = [];
  for (const item of [...primary, ...secondary]) {
    if (seenIds.has(item.id)) continue;
    seenIds.add(item.id);
    out.push(item);
  }
  out.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  return out.slice(0, MAX_ENTRIES);
}

export const useHistoryStore = create<HistoryState>((set, get) => ({
  roomId: null,
  entries: [],
  isLoading: false,

  fetchHistory: async (roomId) => {
    const cached = readCached(roomId);
    set({ roomId, entries: cached, isLoading: true });
    if (isMockMode) {
      set({ isLoading: false });
      return;
    }
    try {
      const serverEntries = await historyApi.listHistory(roomId);
      // Merge only if we are still viewing the same room
      if (get().roomId !== roomId) return;
      const merged = mergeEntries(serverEntries, readCached(roomId).filter((e) => e.id.startsWith('local-')));
      writeCached(roomId, merged);
      set({ entries: merged, isLoading: false });
    } catch {
      if (get().roomId === roomId) {
        set({ isLoading: false });
      }
    }
  },

  recordAction: async (roomId, input) => {
    const cleanSummary = input.summary.trim().slice(0, 300);
    if (!cleanSummary) return;

    const tempId = makeTempId();
    const optimistic: HistoryEntry = {
      id: tempId,
      room_id: roomId,
      member_id: input.memberId ?? null,
      actor_nickname: input.actorNickname || i18n.t('place.defaultMember'),
      actor_avatar_url: input.actorAvatarUrl ?? null,
      action_type: input.actionType,
      summary: cleanSummary,
      details: input.details ?? null,
      created_at: new Date().toISOString(),
    };

    const current = get().roomId === roomId ? get().entries : readCached(roomId);
    const nextLocal = mergeEntries([optimistic], current);
    writeCached(roomId, nextLocal);
    if (get().roomId === roomId || get().roomId === null) {
      set({ roomId, entries: nextLocal });
    }

    if (isMockMode) return;
    try {
      const saved = await historyApi.createHistory(roomId, {
        action_type: input.actionType,
        summary: cleanSummary,
        details: input.details,
      });
      const latest = get().roomId === roomId ? get().entries : readCached(roomId);
      const replaced = mergeEntries([saved], latest.filter((e) => e.id !== tempId));
      writeCached(roomId, replaced);
      if (get().roomId === roomId) {
        set({ entries: replaced });
      }
    } catch {
      // Keep local optimistic entry if backend is unavailable
    }
  },

  receiveRealtimeEntry: (entry) => {
    const state = get();
    if (state.roomId && state.roomId !== entry.room_id) return;
    const entryMs = new Date(entry.created_at).getTime();
    // Deduplicate against optimistic local-* entry created by ourselves seconds earlier
    const filtered = state.entries.filter((existing) => {
      if (existing.id === entry.id) return false;
      if (
        existing.id.startsWith('local-') &&
        existing.action_type === entry.action_type &&
        existing.summary === entry.summary &&
        existing.member_id === entry.member_id &&
        Math.abs(new Date(existing.created_at).getTime() - entryMs) < 5000
      ) {
        return false;
      }
      return true;
    });
    const next = mergeEntries([entry], filtered);
    writeCached(entry.room_id, next);
    set({ roomId: entry.room_id, entries: next });
  },

  reset: () => set({ roomId: null, entries: [], isLoading: false }),
}));
