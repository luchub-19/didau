import { create } from 'zustand';
import type { Place } from '../types';
import {
  assignPlaceToActivity,
  lockActivityPlace,
  removeActivity,
  removePlaceFromActivity,
  reorderActivities,
  sortActivities,
  unlockActivity,
  type ActivityItem,
  type ActivityPresetKey,
  type FairnessMode,
  type PlaceNote,
} from '../room/activities';

interface PersistedRoomPlan {
  activities: ActivityItem[];
  notes: PlaceNote[];
  fairnessMode: FairnessMode;
}

interface ActivityState {
  roomId: string | null;
  activities: ActivityItem[];
  notes: PlaceNote[];
  fairnessMode: FairnessMode;

  initForRoom: (roomId: string, places: readonly Place[]) => void;
  addActivity: (opts: { presetKey?: ActivityPresetKey; customTitle?: string }) => ActivityItem;
  renameActivity: (activityId: string, customTitle: string) => void;
  setActivityTime: (activityId: string, optionalTime: string | null) => void;
  deleteActivity: (activityId: string) => void;
  moveActivity: (fromIdx: number, toIdx: number) => void;
  assignPlace: (placeId: string, targetActivityId: string) => void;
  unassignPlace: (placeId: string, activityId: string) => void;
  lockActivity: (activityId: string, placeId: string) => void;
  unlockActivity: (activityId: string) => void;
  setFairnessMode: (mode: FairnessMode) => void;
  addNote: (input: {
    placeId: string;
    memberId: string;
    nickname: string;
    avatarUrl?: string | null;
    content: string;
  }) => void;
  deleteNote: (noteId: string) => void;
  reset: () => void;
}

const STORAGE_PREFIX = 'tripper.room.plan.v1.';
const LEGACY_STORAGE_PREFIX = 'hp.room.plan.v1.';
const MOCK_DEMO_ROOM_ID = 'c1f7a0b3-6c8a-4d45-9e28-86d48e89ef21';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

function readPersisted(roomId: string): PersistedRoomPlan | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw =
      window.localStorage.getItem(`${STORAGE_PREFIX}${roomId}`) ??
      window.localStorage.getItem(`${LEGACY_STORAGE_PREFIX}${roomId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedRoomPlan>;
    if (!Array.isArray(parsed.activities) || !Array.isArray(parsed.notes)) return null;
    return {
      activities: sortActivities(parsed.activities),
      notes: parsed.notes,
      fairnessMode:
        parsed.fairnessMode === 'minsum' ||
        parsed.fairnessMode === 'balanced' ||
        parsed.fairnessMode === 'minmax'
          ? parsed.fairnessMode
          : 'balanced',
    };
  } catch {
    return null;
  }
}

function writePersisted(roomId: string | null, data: PersistedRoomPlan): void {
  if (!roomId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${roomId}`, JSON.stringify(data));
  } catch {
    // Ignore quota or SSR restrictions
  }
}

function activityGroupKey(act: Pick<ActivityItem, 'id' | 'presetKey' | 'customTitle'>): string {
  const custom = act.customTitle?.trim().toLowerCase();
  if (custom) return `custom:${custom}`;
  if (act.presetKey) return `preset:${act.presetKey}`;
  return `id:${act.id}`;
}

/** Gộp các hoạt động trùng loại/tên (VD: 2 thẻ cùng là "Ăn tối") thành một hoạt động chung. */
function mergeDuplicateActivities(list: readonly ActivityItem[]): ActivityItem[] {
  const sorted = sortActivities(list);
  const byKey = new Map<string, ActivityItem>();
  const result: ActivityItem[] = [];

  for (const act of sorted) {
    const key = activityGroupKey(act);
    const existing = byKey.get(key);
    if (!existing) {
      const copy: ActivityItem = { ...act, placeIds: [...act.placeIds] };
      byKey.set(key, copy);
      result.push(copy);
    } else {
      for (const pid of act.placeIds) {
        if (!existing.placeIds.includes(pid)) {
          existing.placeIds.push(pid);
        }
      }
      if (!existing.lockedPlaceId && act.lockedPlaceId) {
        existing.lockedPlaceId = act.lockedPlaceId;
      }
      if (!existing.optionalTime && act.optionalTime) {
        existing.optionalTime = act.optionalTime;
      }
    }
  }

  return result.map((a, idx) => ({ ...a, order: idx }));
}

function seedMockRoomActivities(places: readonly Place[]): ActivityItem[] {
  const valid = places.filter((p) => p.status !== 'REJECTED');
  const foodIds = valid.filter((p) => p.category === 'FOOD').map((p) => p.id);
  const drinkIds = valid.filter((p) => p.category === 'DRINK').map((p) => p.id);

  const seeded: ActivityItem[] = [];
  if (foodIds.length > 0) {
    seeded.push({
      id: 'act-seed-dinner',
      presetKey: 'dinner',
      order: seeded.length,
      placeIds: foodIds,
      lockedPlaceId: null,
      optionalTime: null,
    });
  }
  if (drinkIds.length > 0) {
    seeded.push({
      id: 'act-seed-cafe',
      presetKey: 'cafe',
      order: seeded.length,
      placeIds: drinkIds,
      lockedPlaceId: null,
      optionalTime: null,
    });
  }
  return seeded;
}

export const useActivityStore = create<ActivityState>((set, get) => ({
  roomId: null,
  activities: [],
  notes: [],
  fairnessMode: 'balanced',

  initForRoom: (roomId, places) => {
    const existingIds = new Set(places.map((p) => p.id));
    const current = get();
    if (current.roomId === roomId) {
      // Keep current state in sync if places were removed from store & merge any duplicate activity groups
      const cleaned = current.activities.map((act) => {
        if (existingIds.size === 0) return act;
        const nextPlaceIds = act.placeIds.filter((id) => existingIds.has(id));
        const nextLocked =
          act.lockedPlaceId && existingIds.has(act.lockedPlaceId) ? act.lockedPlaceId : null;
        return { ...act, placeIds: nextPlaceIds, lockedPlaceId: nextLocked };
      });
      const merged = mergeDuplicateActivities(cleaned);
      set({ activities: merged });
      writePersisted(roomId, {
        activities: merged,
        notes: current.notes,
        fairnessMode: current.fairnessMode,
      });
      return;
    }

    const saved = readPersisted(roomId);
    if (saved) {
      const cleaned =
        existingIds.size > 0
          ? saved.activities.map((act) => ({
              ...act,
              placeIds: act.placeIds.filter((id) => existingIds.has(id)),
              lockedPlaceId:
                act.lockedPlaceId && existingIds.has(act.lockedPlaceId) ? act.lockedPlaceId : null,
            }))
          : saved.activities;
      const merged = mergeDuplicateActivities(cleaned);
      set({
        roomId,
        activities: merged,
        notes: saved.notes,
        fairnessMode: saved.fairnessMode,
      });
      writePersisted(roomId, {
        activities: merged,
        notes: saved.notes,
        fairnessMode: saved.fairnessMode,
      });
      return;
    }

    const initialActivities = roomId === MOCK_DEMO_ROOM_ID ? seedMockRoomActivities(places) : [];
    set({
      roomId,
      activities: initialActivities,
      notes: [],
      fairnessMode: 'balanced',
    });
    writePersisted(roomId, {
      activities: initialActivities,
      notes: [],
      fairnessMode: 'balanced',
    });
  },

  addActivity: ({ presetKey, customTitle }) => {
    const state = get();
    const trimmedCustom = customTitle?.trim() || undefined;
    const candidateKey = activityGroupKey({ id: '', presetKey, customTitle: trimmedCustom });
    const existing = state.activities.find((a) => activityGroupKey(a) === candidateKey);
    if (existing) {
      return existing;
    }
    const item: ActivityItem = {
      id: makeId('act'),
      presetKey,
      customTitle: trimmedCustom,
      order: state.activities.length,
      placeIds: [],
      lockedPlaceId: null,
      optionalTime: null,
    };
    const next = sortActivities([...state.activities, item]);
    set({ activities: next });
    writePersisted(state.roomId, {
      activities: next,
      notes: state.notes,
      fairnessMode: state.fairnessMode,
    });
    return item;
  },

  renameActivity: (activityId, customTitle) => {
    const state = get();
    const trimmed = customTitle.trim();
    if (!trimmed) return;
    const next = state.activities.map((a) =>
      a.id === activityId ? { ...a, presetKey: undefined, customTitle: trimmed } : a,
    );
    set({ activities: next });
    writePersisted(state.roomId, {
      activities: next,
      notes: state.notes,
      fairnessMode: state.fairnessMode,
    });
  },

  setActivityTime: (activityId, optionalTime) => {
    const state = get();
    const clean = optionalTime?.trim() ? optionalTime.trim() : null;
    const next = state.activities.map((a) =>
      a.id === activityId ? { ...a, optionalTime: clean } : a,
    );
    set({ activities: next });
    writePersisted(state.roomId, {
      activities: next,
      notes: state.notes,
      fairnessMode: state.fairnessMode,
    });
  },

  deleteActivity: (activityId) => {
    const state = get();
    const next = removeActivity(state.activities, activityId);
    set({ activities: next });
    writePersisted(state.roomId, {
      activities: next,
      notes: state.notes,
      fairnessMode: state.fairnessMode,
    });
  },

  moveActivity: (fromIdx, toIdx) => {
    const state = get();
    const next = reorderActivities(state.activities, fromIdx, toIdx);
    set({ activities: next });
    writePersisted(state.roomId, {
      activities: next,
      notes: state.notes,
      fairnessMode: state.fairnessMode,
    });
  },

  assignPlace: (placeId, targetActivityId) => {
    const state = get();
    const next = assignPlaceToActivity(state.activities, placeId, targetActivityId);
    set({ activities: next });
    writePersisted(state.roomId, {
      activities: next,
      notes: state.notes,
      fairnessMode: state.fairnessMode,
    });
  },

  unassignPlace: (placeId, activityId) => {
    const state = get();
    const next = removePlaceFromActivity(state.activities, placeId, activityId);
    set({ activities: next });
    writePersisted(state.roomId, {
      activities: next,
      notes: state.notes,
      fairnessMode: state.fairnessMode,
    });
  },

  lockActivity: (activityId, placeId) => {
    const state = get();
    const next = lockActivityPlace(state.activities, activityId, placeId);
    set({ activities: next });
    writePersisted(state.roomId, {
      activities: next,
      notes: state.notes,
      fairnessMode: state.fairnessMode,
    });
  },

  unlockActivity: (activityId) => {
    const state = get();
    const next = unlockActivity(state.activities, activityId);
    set({ activities: next });
    writePersisted(state.roomId, {
      activities: next,
      notes: state.notes,
      fairnessMode: state.fairnessMode,
    });
  },

  setFairnessMode: (mode) => {
    const state = get();
    set({ fairnessMode: mode });
    writePersisted(state.roomId, {
      activities: state.activities,
      notes: state.notes,
      fairnessMode: mode,
    });
  },

  addNote: ({ placeId, memberId, nickname, avatarUrl, content }) => {
    const clean = content.trim();
    if (!clean || clean.length > 400) return;
    const state = get();
    const note: PlaceNote = {
      id: makeId('note'),
      placeId,
      memberId,
      nickname,
      avatarUrl,
      content: clean,
      createdAt: new Date().toISOString(),
    };
    const nextNotes = [...state.notes, note];
    set({ notes: nextNotes });
    writePersisted(state.roomId, {
      activities: state.activities,
      notes: nextNotes,
      fairnessMode: state.fairnessMode,
    });
  },

  deleteNote: (noteId) => {
    const state = get();
    const nextNotes = state.notes.filter((n) => n.id !== noteId);
    set({ notes: nextNotes });
    writePersisted(state.roomId, {
      activities: state.activities,
      notes: nextNotes,
      fairnessMode: state.fairnessMode,
    });
  },

  reset: () => {
    set({ roomId: null, activities: [], notes: [], fairnessMode: 'balanced' });
  },
}));
