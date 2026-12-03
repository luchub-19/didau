// Pure domain logic for "Chuoi Hoat dong (tu dong phan loai quan theo chuc nang) -> Chot linh hoat (OMP + Layered DP)"
import type { FairnessMode, OmpStageInput, Place, PlaceCategory } from '../types';

export type { FairnessMode };

export type ActivityPresetKey =
  | 'dinner'
  | 'cafe'
  | 'hangout'
  | 'lunch'
  | 'round2'
  | 'sightseeing'
  | 'shopping'
  | 'stay'
  | 'other';

export interface ActivityItem {
  id: string;
  presetKey?: ActivityPresetKey;
  customTitle?: string;
  order: number;
  placeIds: string[];
  lockedPlaceId: string | null;
  optionalTime: string | null;
}

export interface PlaceNote {
  id: string;
  placeId: string;
  memberId: string;
  nickname: string;
  avatarUrl?: string | null;
  content: string;
  createdAt: string;
}

export const FAIRNESS_PARAMS: Record<FairnessMode, { lambda: number; k: number }> = {
  minsum: { lambda: 0.0, k: 1.0 },
  balanced: { lambda: 1.0, k: 2.0 },
  minmax: { lambda: 2.0, k: 3.0 },
};

export const ACTIVITY_PRESET_KEYS: readonly ActivityPresetKey[] = [
  'dinner',
  'cafe',
  'hangout',
  'lunch',
  'round2',
];

export function sortActivities(activities: readonly ActivityItem[]): ActivityItem[] {
  return [...activities]
    .sort((a, b) => a.order - b.order)
    .map((item, idx) => ({ ...item, order: idx }));
}

export function resolveActivityTitle(
  activity: Pick<ActivityItem, 'presetKey' | 'customTitle'>,
  t: (key: `workspace.activities.presets.${ActivityPresetKey}`) => string,
): string {
  if (activity.customTitle && activity.customTitle.trim()) {
    return activity.customTitle.trim();
  }
  if (activity.presetKey) {
    return t(`workspace.activities.presets.${activity.presetKey}`);
  }
  return t('workspace.activities.presets.hangout');
}

export function poolPlaces(allPlaces: readonly Place[], activities: readonly ActivityItem[]): Place[] {
  const assigned = new Set<string>();
  for (const act of activities) {
    for (const pid of act.placeIds) {
      assigned.add(pid);
    }
  }
  return allPlaces.filter((p) => p.status !== 'REJECTED' && !assigned.has(p.id));
}

export function activityOfPlace(placeId: string, activities: readonly ActivityItem[]): ActivityItem | null {
  for (const act of activities) {
    if (act.placeIds.includes(placeId)) return act;
  }
  return null;
}

export function hasAnyLockedActivity(activities: readonly ActivityItem[]): boolean {
  return activities.some((act) => Boolean(act.lockedPlaceId && act.placeIds.includes(act.lockedPlaceId)));
}

export function reorderActivities(
  activities: readonly ActivityItem[],
  fromIdx: number,
  toIdx: number,
): ActivityItem[] {
  const ordered = sortActivities(activities);
  if (
    fromIdx < 0 ||
    toIdx < 0 ||
    fromIdx >= ordered.length ||
    toIdx >= ordered.length ||
    fromIdx === toIdx
  ) {
    return ordered;
  }
  const [moved] = ordered.splice(fromIdx, 1);
  ordered.splice(toIdx, 0, moved);
  return ordered.map((item, idx) => ({ ...item, order: idx }));
}

export function assignPlaceToActivity(
  activities: readonly ActivityItem[],
  placeId: string,
  targetActivityId: string,
): ActivityItem[] {
  return activities.map((act) => {
    const filteredIds = act.placeIds.filter((id) => id !== placeId);
    const nextLocked = act.lockedPlaceId === placeId ? null : act.lockedPlaceId;
    if (act.id === targetActivityId) {
      return {
        ...act,
        placeIds: [...filteredIds, placeId],
        lockedPlaceId: nextLocked,
      };
    }
    return {
      ...act,
      placeIds: filteredIds,
      lockedPlaceId: nextLocked,
    };
  });
}

export function removePlaceFromActivity(
  activities: readonly ActivityItem[],
  placeId: string,
  activityId: string,
): ActivityItem[] {
  return activities.map((act) => {
    if (act.id !== activityId) return act;
    return {
      ...act,
      placeIds: act.placeIds.filter((id) => id !== placeId),
      lockedPlaceId: act.lockedPlaceId === placeId ? null : act.lockedPlaceId,
    };
  });
}

export function defaultPresetForCategory(
  category: PlaceCategory | string | null | undefined,
): ActivityPresetKey {
  switch (category) {
    case 'FOOD':
      return 'dinner';
    case 'DRINK':
      return 'cafe';
    case 'ENTERTAINMENT':
      return 'hangout';
    case 'SIGHTSEEING':
      return 'sightseeing';
    case 'SHOPPING':
      return 'shopping';
    case 'ACCOMMODATION':
      return 'stay';
    default:
      return 'other';
  }
}

export function autoAssignPlaceToActivities(
  activities: readonly ActivityItem[],
  place: Pick<Place, 'id' | 'category'>,
  preferredActivityId?: string | null,
  makeActivityId: (preset: ActivityPresetKey) => string = (preset) => `act-auto-${preset}`,
): ActivityItem[] {
  const ordered = sortActivities(activities);
  if (preferredActivityId && ordered.some((act) => act.id === preferredActivityId)) {
    return assignPlaceToActivity(ordered, place.id, preferredActivityId);
  }

  if (ordered.some((act) => act.placeIds.includes(place.id))) {
    return ordered;
  }

  const preset = defaultPresetForCategory(place.category);
  const existingTarget =
    preset === 'dinner'
      ? ordered.find((a) => !a.customTitle?.trim() && a.presetKey === 'dinner') ??
        ordered.find((a) => !a.customTitle?.trim() && a.presetKey === 'lunch')
      : ordered.find((a) => !a.customTitle?.trim() && a.presetKey === preset);

  if (existingTarget) {
    return assignPlaceToActivity(ordered, place.id, existingTarget.id);
  }

  const created: ActivityItem = {
    id: makeActivityId(preset),
    presetKey: preset,
    order: ordered.length,
    placeIds: [place.id],
    lockedPlaceId: null,
    optionalTime: null,
  };
  return sortActivities([...ordered, created]);
}

export function removeActivity(activities: readonly ActivityItem[], activityId: string): ActivityItem[] {
  return sortActivities(activities.filter((act) => act.id !== activityId));
}

export function lockActivityPlace(
  activities: readonly ActivityItem[],
  activityId: string,
  placeId: string,
): ActivityItem[] {
  return activities.map((act) => {
    if (act.id !== activityId) return act;
    if (!act.placeIds.includes(placeId)) return act;
    return { ...act, lockedPlaceId: placeId };
  });
}

export function unlockActivity(activities: readonly ActivityItem[], activityId: string): ActivityItem[] {
  return activities.map((act) => (act.id === activityId ? { ...act, lockedPlaceId: null } : act));
}

/**
 * Chuẩn bị payload chặng cho `POST /api/v1/rooms/{room_id}/omp/recommend`.
 * Chỉ kích hoạt gọi API khi có ít nhất 1 chặng chưa chốt có >= 2 ứng viên đứng đầu (có toạ độ).
 */
export function buildOmpStageInputs(
  activities: readonly ActivityItem[],
  places: readonly Place[],
): { stages: OmpStageInput[]; hasCompetingStage: boolean } {
  const byId = new Map(places.map((p) => [p.id, p]));
  const ordered = sortActivities(activities);

  const stages: OmpStageInput[] = [];
  let hasCompetingStage = false;

  for (const act of ordered) {
    const actPlaces = act.placeIds
      .map((id) => byId.get(id))
      .filter((p): p is Place => Boolean(p && p.latitude != null && p.longitude != null));
    if (actPlaces.length === 0) continue;

    if (act.lockedPlaceId) {
      const locked = actPlaces.find((p) => p.id === act.lockedPlaceId);
      if (locked) {
        stages.push({
          activity_id: act.id,
          place_ids: actPlaces.map((p) => p.id),
          locked_place_id: locked.id,
        });
        continue;
      }
    }

    const hasVotes = actPlaces.some((p) => p.upvotes + p.downvotes > 0);
    let stageCandidates = actPlaces;
    if (hasVotes) {
      const maxScore = Math.max(...actPlaces.map((p) => p.score));
      stageCandidates = actPlaces.filter((p) => p.score === maxScore);
    }

    if (stageCandidates.length >= 2) {
      hasCompetingStage = true;
    }

    stages.push({
      activity_id: act.id,
      place_ids: actPlaces.map((p) => p.id),
      locked_place_id: null,
    });
  }

  return { stages, hasCompetingStage };
}
