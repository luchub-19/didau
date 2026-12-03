import { create } from 'zustand';
import i18n from '../i18n';
import {
  historyApi,
  type HistoryActionType,
  type HistoryEntry,
} from '../services/api/historyApi';
import type { ActivityItem } from '../room/activities';

const isMockMode = import.meta.env.VITE_ENABLE_MOCK === 'true';

const STORAGE_PREFIX = 'tripper.room.history.v1.';
const SEEN_STORAGE_PREFIX = 'tripper.room.history.seen.v1.';
const MAX_ENTRIES = 120;
const MAX_SEEN_IDS = 240;

export function formatHistoryTimeLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${hh}:${mm} · ${dd}/${mo}`;
}

export function canRevertHistoryEntry(entry: HistoryEntry): boolean {
  const details = entry.details;
  if (!details || typeof details !== 'object') return false;
  if (details.before_snapshot && typeof details.before_snapshot === 'object') {
    return true;
  }
  if (details.kind === 'add' && typeof details.itemId === 'string' && details.itemId.length > 0) {
    return true;
  }
  return false;
}

export interface RecordHistoryInput {
  actionType: HistoryActionType;
  summary: string;
  details?: Record<string, unknown>;
  actorNickname: string;
  actorAvatarUrl?: string | null;
  memberId?: string | null;
}

export interface RevertHistoryOptions {
  actorNickname: string;
  actorAvatarUrl?: string | null;
  memberId?: string | null;
  currentActivities?: ActivityItem[];
  onRestoreActivities?: (activities: ActivityItem[]) => void;
}

interface HistoryState {
  roomId: string | null;
  entries: HistoryEntry[];
  seenIds: string[];
  unreadCount: number;
  isLoading: boolean;
  revertingId: string | null;

  fetchHistory: (roomId: string) => Promise<void>;
  recordAction: (roomId: string, input: RecordHistoryInput) => Promise<void>;
  revertAction: (
    roomId: string,
    target: HistoryEntry,
    opts: RevertHistoryOptions,
  ) => Promise<{ entry: HistoryEntry; scheduleRestored: boolean; placeRestored: boolean; placeRemovedId: string | null }>;
  receiveRealtimeEntry: (entry: HistoryEntry) => void;
  markAllRead: (roomId: string) => void;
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

function dedupeIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_SEEN_IDS) break;
  }
  return out;
}

function readSeenIds(roomId: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${SEEN_STORAGE_PREFIX}${roomId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? dedupeIds(parsed.filter((item): item is string => typeof item === 'string'))
      : [];
  } catch {
    return [];
  }
}

function writeSeenIds(roomId: string, ids: readonly string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${SEEN_STORAGE_PREFIX}${roomId}`,
      JSON.stringify(dedupeIds(ids)),
    );
  } catch {
    // Ignore storage quota restrictions
  }
}

function countUnread(entries: readonly HistoryEntry[], seenIds: readonly string[]): number {
  const seenSet = new Set(seenIds);
  let count = 0;
  for (const entry of entries) {
    if (!seenSet.has(entry.id)) count += 1;
  }
  return count;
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
  seenIds: [],
  unreadCount: 0,
  isLoading: false,
  revertingId: null,

  fetchHistory: async (roomId) => {
    const cached = readCached(roomId);
    const seen = readSeenIds(roomId);
    set({
      roomId,
      entries: cached,
      seenIds: seen,
      unreadCount: countUnread(cached, seen),
      isLoading: true,
    });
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
      const latestSeen = get().roomId === roomId ? get().seenIds : readSeenIds(roomId);
      set({
        entries: merged,
        seenIds: latestSeen,
        unreadCount: countUnread(merged, latestSeen),
        isLoading: false,
      });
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
    const seen = get().roomId === roomId ? get().seenIds : readSeenIds(roomId);
    if (get().roomId === roomId || get().roomId === null) {
      set({
        roomId,
        entries: nextLocal,
        seenIds: seen,
        unreadCount: countUnread(nextLocal, seen),
      });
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
      const latestSeen = get().roomId === roomId ? get().seenIds : readSeenIds(roomId);
      let nextSeen = latestSeen;
      if (latestSeen.includes(tempId)) {
        nextSeen = dedupeIds([saved.id, ...latestSeen.filter((id) => id !== tempId)]);
        writeSeenIds(roomId, nextSeen);
      }
      if (get().roomId === roomId) {
        set({
          entries: replaced,
          seenIds: nextSeen,
          unreadCount: countUnread(replaced, nextSeen),
        });
      }
    } catch {
      // Keep local optimistic entry if backend is unavailable
    }
  },

  revertAction: async (roomId, target, opts) => {
    const actor = opts.actorNickname || i18n.t('place.defaultMember');
    const timeLabel = formatHistoryTimeLabel(target.created_at);
    const revertSummary = i18n
      .t('history.entries.reverted', {
        actor,
        action: target.summary,
        time: timeLabel,
      })
      .slice(0, 300);

    const currentActivities = opts.currentActivities?.map((a) => ({
      ...a,
      placeIds: [...a.placeIds],
    }));

    set({ revertingId: target.id });
    try {
      // Nếu là mốc chỉ lưu local (mock mode hoặc chưa đồng bộ được server)
      if (isMockMode || target.id.startsWith('local-')) {
        const snap = (target.details?.before_snapshot ?? null) as Record<string, unknown> | null;
        if (snap && Array.isArray(snap.activities) && opts.onRestoreActivities) {
          opts.onRestoreActivities(snap.activities as ActivityItem[]);
        }
        const localEntry: HistoryEntry = {
          id: makeTempId(),
          room_id: roomId,
          member_id: opts.memberId ?? null,
          actor_nickname: actor,
          actor_avatar_url: opts.actorAvatarUrl ?? null,
          action_type: 'reverted',
          summary: revertSummary,
          details: {
            reverted_entry_id: target.id,
            reverted_summary: target.summary,
            reverted_at: target.created_at,
            before_snapshot: {
              ...(currentActivities ? { activities: currentActivities } : {}),
            },
          },
          created_at: new Date().toISOString(),
        };
        const latest = get().roomId === roomId ? get().entries : readCached(roomId);
        const merged = mergeEntries([localEntry], latest);
        writeCached(roomId, merged);
        const latestSeen = get().roomId === roomId ? get().seenIds : readSeenIds(roomId);
        set({
          roomId,
          entries: merged,
          seenIds: latestSeen,
          unreadCount: countUnread(merged, latestSeen),
          revertingId: null,
        });
        return {
          entry: localEntry,
          scheduleRestored: false,
          placeRestored: false,
          placeRemovedId: null,
        };
      }

      const res = await historyApi.revertHistory(roomId, target.id, {
        summary: revertSummary,
        current_activities: currentActivities as unknown as Record<string, unknown>[] | undefined,
      });

      if (Array.isArray(res.restored_activities) && opts.onRestoreActivities) {
        opts.onRestoreActivities(res.restored_activities as unknown as ActivityItem[]);
      }

      const latest = get().roomId === roomId ? get().entries : readCached(roomId);
      const merged = mergeEntries([res.entry], latest);
      writeCached(roomId, merged);
      const latestSeen = get().roomId === roomId ? get().seenIds : readSeenIds(roomId);
      set({
        roomId,
        entries: merged,
        seenIds: latestSeen,
        unreadCount: countUnread(merged, latestSeen),
        revertingId: null,
      });

      return {
        entry: res.entry,
        scheduleRestored: res.schedule_restored,
        placeRestored: res.place_restored,
        placeRemovedId: res.place_removed_id,
      };
    } catch (err) {
      set({ revertingId: null });
      throw err;
    }
  },

  receiveRealtimeEntry: (entry) => {
    const state = get();
    if (state.roomId && state.roomId !== entry.room_id) return;
    const entryMs = new Date(entry.created_at).getTime();
    const removedLocalSeenIds: string[] = [];
    const currentSeen = state.roomId === entry.room_id ? state.seenIds : readSeenIds(entry.room_id);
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
        if (currentSeen.includes(existing.id)) {
          removedLocalSeenIds.push(existing.id);
        }
        return false;
      }
      return true;
    });
    const next = mergeEntries([entry], filtered);
    writeCached(entry.room_id, next);
    let nextSeen = currentSeen;
    if (removedLocalSeenIds.length > 0) {
      nextSeen = dedupeIds([
        entry.id,
        ...currentSeen.filter((id) => !removedLocalSeenIds.includes(id)),
      ]);
      writeSeenIds(entry.room_id, nextSeen);
    }
    set({
      roomId: entry.room_id,
      entries: next,
      seenIds: nextSeen,
      unreadCount: countUnread(next, nextSeen),
    });
  },

  markAllRead: (roomId) => {
    const state = get();
    const currentEntries = state.roomId === roomId ? state.entries : readCached(roomId);
    const currentSeen = state.roomId === roomId ? state.seenIds : readSeenIds(roomId);
    const nextSeen = dedupeIds([...currentEntries.map((e) => e.id), ...currentSeen]);
    writeSeenIds(roomId, nextSeen);
    if (state.roomId === roomId || state.roomId === null) {
      set({ roomId, seenIds: nextSeen, unreadCount: 0 });
    }
  },

  reset: () => set({ roomId: null, entries: [], seenIds: [], unreadCount: 0, isLoading: false, revertingId: null }),
}));
