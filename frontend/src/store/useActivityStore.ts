import { create } from 'zustand';
import type { Place } from '../types';
import { roomApi } from '../services/api/roomApi';
import { tokenStorage } from '../services/storage/tokenStorage';
import {
  assignPlaceToActivity,
  autoAssignPlaceToActivities,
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
  knownPlaceIds?: string[];
}

interface ActivityState {
  roomId: string | null;
  activities: ActivityItem[];
  notes: PlaceNote[];
  fairnessMode: FairnessMode;
  knownPlaceIds: string[];
  pendingTargetActivityId: string | null;

  initForRoom: (roomId: string, places: readonly Place[], remoteActivities?: readonly ActivityItem[] | null) => void;
  applyRemoteActivities: (roomId: string, activities: readonly ActivityItem[]) => void;
  setPendingTargetActivity: (activityId: string | null) => void;
  addActivity: (opts: { presetKey?: ActivityPresetKey; customTitle?: string }) => ActivityItem;
  renameActivity: (activityId: string, customTitle: string) => void;
  setActivityTime: (activityId: string, optionalTime: string | null) => void;
  deleteActivity: (activityId: string) => void;
  moveActivity: (fromIdx: number, toIdx: number) => void;
  assignPlace: (placeId: string, targetActivityId: string) => void;
  assignNewPlace: (place: Pick<Place, 'id' | 'category'>, preferredActivityId?: string | null) => void;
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
  restoreActivities: (activities: ActivityItem[]) => void;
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
      knownPlaceIds: Array.isArray(parsed.knownPlaceIds)
        ? parsed.knownPlaceIds.filter((x): x is string => typeof x === 'string')
        : undefined,
    };
  } catch {
    return null;
  }
}

function writePersisted(
  roomId: string | null,
  data: PersistedRoomPlan,
): void {
  if (!roomId || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}${roomId}`, JSON.stringify(data));
  } catch {
    // Ignore quota or SSR restrictions
  }
}

function persistState(state: ActivityState): void {
  writePersisted(state.roomId, {
    activities: state.activities,
    notes: state.notes,
    fairnessMode: state.fairnessMode,
    knownPlaceIds: state.knownPlaceIds,
  });
}

/** Đồng bộ danh sách chặng lên backend để phát WebSocket realtime tới tất cả thành viên khác trong phòng. */
function syncActivitiesToServer(roomId: string | null, activities: ActivityItem[]): void {
  if (!roomId || typeof window === 'undefined') return;
  if (import.meta.env.VITE_ENABLE_MOCK === 'true') return;
  if (!tokenStorage.getToken()) return;
  void roomApi.updateActivities(roomId, activities).catch(() => {
    // Bỏ qua lỗi mạng nền; localStorage vẫn giữ trạng thái lạc quan
  });
}

function normalizeRemoteActivities(activities: readonly ActivityItem[]): ActivityItem[] {
  return sortActivities(
    activities.map((a, idx) => ({
      id: typeof a.id === 'string' && a.id ? a.id : makeId('act'),
      presetKey: a.presetKey,
      customTitle: a.customTitle,
      order: typeof a.order === 'number' ? a.order : idx,
      placeIds: Array.isArray(a.placeIds)
        ? a.placeIds.filter((pid): pid is string => typeof pid === 'string')
        : [],
      lockedPlaceId: typeof a.lockedPlaceId === 'string' ? a.lockedPlaceId : null,
      optionalTime: typeof a.optionalTime === 'string' ? a.optionalTime : null,
    })),
  );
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

function routeUnseenPlaces(
  baseActivities: readonly ActivityItem[],
  places: readonly Place[],
  knownIds: ReadonlySet<string>,
  preferredActivityId: string | null = null,
): ActivityItem[] {
  let next = mergeDuplicateActivities(baseActivities);
  const assigned = new Set(next.flatMap((a) => a.placeIds));
  for (const p of places) {
    if (p.status === 'REJECTED') continue;
    if (assigned.has(p.id) || knownIds.has(p.id)) continue;
    next = autoAssignPlaceToActivities(next, p, preferredActivityId, () => makeId('act'));
    assigned.add(p.id);
  }
  return mergeDuplicateActivities(next);
}

function seedMockRoomActivities(places: readonly Place[]): ActivityItem[] {
  const valid = places.filter((p) => p.status !== 'REJECTED');
  let seeded: ActivityItem[] = [];
  for (const p of valid) {
    seeded = autoAssignPlaceToActivities(seeded, p, null, (preset) => `act-seed-${preset}`);
  }
  return mergeDuplicateActivities(seeded);
}

export const useActivityStore = create<ActivityState>((set, get) => ({
  roomId: null,
  activities: [],
  notes: [],
  fairnessMode: 'balanced',
  knownPlaceIds: [],
  pendingTargetActivityId: null,

  setPendingTargetActivity: (activityId) => {
    set({ pendingTargetActivityId: activityId });
  },

  applyRemoteActivities: (roomId, remoteActivities) => {
    const current = get();
    if (current.roomId && current.roomId !== roomId) return;
    const normalized = normalizeRemoteActivities(remoteActivities);
    const nextKnown = Array.from(
      new Set([...current.knownPlaceIds, ...normalized.flatMap((a) => a.placeIds)]),
    );
    set({
      roomId,
      activities: normalized,
      knownPlaceIds: nextKnown,
    });
    writePersisted(roomId, {
      activities: normalized,
      notes: current.notes,
      fairnessMode: current.fairnessMode,
      knownPlaceIds: nextKnown,
    });
  },

  initForRoom: (roomId, places, remoteActivities = null) => {
    const existingIds = new Set(places.map((p) => p.id));
    const current = get();
    if (current.roomId === roomId) {
      // Keep current state in sync if places were removed from store & route genuinely new places by category
      const cleaned = current.activities.map((act) => {
        if (existingIds.size === 0) return act;
        const nextPlaceIds = act.placeIds.filter((id) => existingIds.has(id));
        const nextLocked =
          act.lockedPlaceId && existingIds.has(act.lockedPlaceId) ? act.lockedPlaceId : null;
        return { ...act, placeIds: nextPlaceIds, lockedPlaceId: nextLocked };
      });
      const knownSet = new Set(current.knownPlaceIds);
      const nextActivities = routeUnseenPlaces(
        cleaned,
        places,
        knownSet,
        current.pendingTargetActivityId,
      );
      const nextKnown = Array.from(new Set([...current.knownPlaceIds.filter((id) => existingIds.size === 0 || existingIds.has(id)), ...places.map((p) => p.id)]));
      set({ activities: nextActivities, knownPlaceIds: nextKnown });
      writePersisted(roomId, {
        activities: nextActivities,
        notes: current.notes,
        fairnessMode: current.fairnessMode,
        knownPlaceIds: nextKnown,
      });
      return;
    }

    const saved = readPersisted(roomId);
    if (Array.isArray(remoteActivities)) {
      const normalizedRemote = normalizeRemoteActivities(remoteActivities);
      const cleaned =
        existingIds.size > 0
          ? normalizedRemote.map((act) => ({
              ...act,
              placeIds: act.placeIds.filter((id) => existingIds.has(id)),
              lockedPlaceId:
                act.lockedPlaceId && existingIds.has(act.lockedPlaceId) ? act.lockedPlaceId : null,
            }))
          : normalizedRemote;
      const remoteKnown = new Set(cleaned.flatMap((act) => act.placeIds));
      const nextActivities = routeUnseenPlaces(cleaned, places, remoteKnown);
      const nextKnown = Array.from(new Set([...remoteKnown, ...places.map((p) => p.id)]));
      const notes = saved?.notes ?? [];
      const fairnessMode = saved?.fairnessMode ?? 'balanced';
      set({
        roomId,
        activities: nextActivities,
        notes,
        fairnessMode,
        knownPlaceIds: nextKnown,
      });
      writePersisted(roomId, {
        activities: nextActivities,
        notes,
        fairnessMode,
        knownPlaceIds: nextKnown,
      });
      return;
    }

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
      const savedKnown = new Set(
        saved.knownPlaceIds ?? cleaned.flatMap((act) => act.placeIds),
      );
      const nextActivities = routeUnseenPlaces(cleaned, places, savedKnown);
      const nextKnown = Array.from(new Set([...savedKnown, ...places.map((p) => p.id)]));
      set({
        roomId,
        activities: nextActivities,
        notes: saved.notes,
        fairnessMode: saved.fairnessMode,
        knownPlaceIds: nextKnown,
      });
      writePersisted(roomId, {
        activities: nextActivities,
        notes: saved.notes,
        fairnessMode: saved.fairnessMode,
        knownPlaceIds: nextKnown,
      });
      return;
    }

    const initialActivities =
      roomId === MOCK_DEMO_ROOM_ID
        ? seedMockRoomActivities(places)
        : routeUnseenPlaces([], places, new Set());
    const initialKnown = places.map((p) => p.id);
    set({
      roomId,
      activities: initialActivities,
      notes: [],
      fairnessMode: 'balanced',
      knownPlaceIds: initialKnown,
    });
    writePersisted(roomId, {
      activities: initialActivities,
      notes: [],
      fairnessMode: 'balanced',
      knownPlaceIds: initialKnown,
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
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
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
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
  },

  setActivityTime: (activityId, optionalTime) => {
    const state = get();
    const clean = optionalTime?.trim() ? optionalTime.trim() : null;
    const next = state.activities.map((a) =>
      a.id === activityId ? { ...a, optionalTime: clean } : a,
    );
    set({ activities: next });
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
  },

  deleteActivity: (activityId) => {
    const state = get();
    const next = removeActivity(state.activities, activityId);
    set({ activities: next });
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
  },

  moveActivity: (fromIdx, toIdx) => {
    const state = get();
    const next = reorderActivities(state.activities, fromIdx, toIdx);
    set({ activities: next });
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
  },

  assignPlace: (placeId, targetActivityId) => {
    const state = get();
    const next = assignPlaceToActivity(state.activities, placeId, targetActivityId);
    const nextKnown = state.knownPlaceIds.includes(placeId)
      ? state.knownPlaceIds
      : [...state.knownPlaceIds, placeId];
    set({ activities: next, knownPlaceIds: nextKnown });
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
  },

  assignNewPlace: (place, preferredActivityId = null) => {
    const state = get();
    const next = mergeDuplicateActivities(
      autoAssignPlaceToActivities(state.activities, place, preferredActivityId, () => makeId('act')),
    );
    const nextKnown = state.knownPlaceIds.includes(place.id)
      ? state.knownPlaceIds
      : [...state.knownPlaceIds, place.id];
    set({ activities: next, knownPlaceIds: nextKnown });
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
  },

  unassignPlace: (placeId, activityId) => {
    const state = get();
    const next = removePlaceFromActivity(state.activities, placeId, activityId);
    set({ activities: next });
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
  },

  lockActivity: (activityId, placeId) => {
    const state = get();
    const next = lockActivityPlace(state.activities, activityId, placeId);
    set({ activities: next });
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
  },

  unlockActivity: (activityId) => {
    const state = get();
    const next = unlockActivity(state.activities, activityId);
    set({ activities: next });
    persistState(get());
    syncActivitiesToServer(state.roomId, next);
  },

  setFairnessMode: (mode) => {
    set({ fairnessMode: mode });
    persistState(get());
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
    persistState(get());
  },

  deleteNote: (noteId) => {
    const state = get();
    const nextNotes = state.notes.filter((n) => n.id !== noteId);
    set({ notes: nextNotes });
    persistState(get());
  },

  restoreActivities: (activities) => {
    const state = get();
    const cloned = sortActivities(
      activities.map((a, idx) => ({
        ...a,
        order: typeof a.order === 'number' ? a.order : idx,
        placeIds: Array.isArray(a.placeIds) ? [...a.placeIds] : [],
      })),
    );
    set({ activities: cloned });
    persistState(get());
    syncActivitiesToServer(state.roomId, cloned);
  },

  reset: () => {
    set({
      roomId: null,
      activities: [],
      notes: [],
      fairnessMode: 'balanced',
      knownPlaceIds: [],
      pendingTargetActivityId: null,
    });
  },
}));
