// Pure domain logic for "Chuoi Hoat dong (tu dong phan loai quan theo chuc nang) -> Chot linh hoat (OMP + Layered DP)"
import type { Place, PlaceCategory, SelfMember } from '../types';
import { haversineKm } from './travel';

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

export type FairnessMode = 'minsum' | 'balanced' | 'minmax';

export const FAIRNESS_PARAMS: Record<FairnessMode, { lambda: number; k: number }> = {
  minsum: { lambda: 0.0, k: 1.0 },
  balanced: { lambda: 1.0, k: 2.0 },
  minmax: { lambda: 2.0, k: 3.0 },
};

export interface OriginPoint {
  memberId: string;
  nickname: string;
  lat: number;
  lng: number;
}

export interface MemberTripSummary {
  memberId: string;
  nickname: string;
  km: number;
  minutes: number;
}

export interface MultiStageOmpResult {
  stageActivityIds: string[];
  recommendedPlaceIds: string[];
  psi: number;
  maxMinutes: number;
  totalKm: number;
  minSumMaxMinutes: number | null;
  savedMinutesVsMinSum: number;
  totalCombinations: number;
  prunedCombinations: number;
  usedFallbackOrigins: boolean;
  memberRoundTrips: MemberTripSummary[];
}

export const ACTIVITY_PRESET_KEYS: readonly ActivityPresetKey[] = [
  'dinner',
  'cafe',
  'hangout',
  'lunch',
  'round2',
];

const DETOUR_FACTOR = 1.3;
const MOTORBIKE_KMH = 25.0;
const EPS = 1e-9;

// Reference HCMC origins used only when < 2 real member origins exist in local preview
export const FALLBACK_ORIGINS: readonly OriginPoint[] = [
  { memberId: 'ref-q1', nickname: 'Q.1', lat: 10.7769, lng: 106.7009 },
  { memberId: 'ref-bt', nickname: 'Binh Thanh', lat: 10.805, lng: 106.707 },
  { memberId: 'ref-td', nickname: 'Thu Duc', lat: 10.848, lng: 106.771 },
  { memberId: 'ref-q7', nickname: 'Q.7', lat: 10.729, lng: 106.718 },
];

export function sortActivities(activities: readonly ActivityItem[]): ActivityItem[] {
  return [...activities]
    .sort((a, b) => a.order - b.order)
    .map((item, idx) => ({ ...item, order: idx }));
}

export function resolveActivityTitle(
  activity: Pick<ActivityItem, 'presetKey' | 'customTitle'>,
  t: (key: string) => string,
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
  if (ordered.some((act) => act.placeIds.includes(place.id))) {
    return ordered;
  }

  if (preferredActivityId && ordered.some((act) => act.id === preferredActivityId)) {
    return assignPlaceToActivity(ordered, place.id, preferredActivityId);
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

function legKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  return haversineKm({ lat: lat1, lng: lng1 }, { lat: lat2, lng: lng2 }) * DETOUR_FACTOR;
}

function minutesForKm(km: number): number {
  return Math.ceil(Math.round((km / MOTORBIKE_KMH) * 60 * 1e6) / 1e6);
}

function ompWeights(n: number, lam: number): number[] {
  if (n <= 0) return [];
  if (n === 1) return [1.0];
  return Array.from({ length: n }, (_, r) => 1.0 + Math.max(0, lam) * (r / (n - 1)));
}

function evalChain(
  combo: readonly Place[],
  middleKm: number,
  origins: readonly OriginPoint[],
  weights: readonly number[],
  k: number,
) {
  const first = combo[0];
  const last = combo[combo.length - 1];
  const distances = origins.map((o) => {
    const out = legKm(o.lat, o.lng, first.latitude as number, first.longitude as number);
    const back = legKm(last.latitude as number, last.longitude as number, o.lat, o.lng);
    return out + middleKm + back;
  });
  const costs = distances.map((d) => (d <= 0 ? 0 : d ** Math.max(1.0, k)));
  const sortedCosts = [...costs].sort((a, b) => a - b);
  const psi = sortedCosts.reduce((sum, c, idx) => sum + weights[idx] * c, 0);
  const maxKm = distances.length ? Math.max(...distances) : 0;
  const totalKm = distances.reduce((s, d) => s + d, 0);
  return { combo, psi, maxKm, totalKm, distances };
}

function runLayeredDp(
  stages: readonly (readonly Place[])[],
  origins: readonly OriginPoint[],
  lam: number,
  k: number,
) {
  const weights = ompWeights(origins.length, lam);
  let best: ReturnType<typeof evalChain> | null = null;

  for (let i1 = 0; i1 < stages[0].length; i1 += 1) {
    // chain[placeIndexInCurrentStage] = { middleKm, path }
    let chain = new Map<number, { middleKm: number; path: number[] }>([
      [i1, { middleKm: 0, path: [i1] }],
    ]);

    for (let t = 1; t < stages.length; t += 1) {
      const next = new Map<number, { middleKm: number; path: number[] }>();
      for (let iv = 0; iv < stages[t].length; iv += 1) {
        const v = stages[t][iv];
        let bestForV: { middleKm: number; path: number[] } | null = null;
        for (const [iu, prev] of chain.entries()) {
          const u = stages[t - 1][iu];
          const edge = legKm(
            u.latitude as number,
            u.longitude as number,
            v.latitude as number,
            v.longitude as number,
          );
          const cand = { middleKm: prev.middleKm + edge, path: [...prev.path, iv] };
          if (bestForV === null || cand.middleKm < bestForV.middleKm - EPS) {
            bestForV = cand;
          }
        }
        if (bestForV) next.set(iv, bestForV);
      }
      chain = next;
    }

    for (const entry of chain.values()) {
      const combo = entry.path.map((idx, stageIdx) => stages[stageIdx][idx]);
      const ev = evalChain(combo, entry.middleKm, origins, weights, k);
      if (
        best === null ||
        ev.psi < best.psi - EPS ||
        (Math.abs(ev.psi - best.psi) <= EPS &&
          (ev.maxKm < best.maxKm - EPS ||
            (Math.abs(ev.maxKm - best.maxKm) <= EPS && ev.totalKm < best.totalKm - EPS)))
      ) {
        best = ev;
      }
    }
  }

  return best;
}

export function extractOrigins(members: readonly SelfMember[]): {
  origins: OriginPoint[];
  usedFallback: boolean;
} {
  const realOrigins: OriginPoint[] = [];
  for (const m of members) {
    if (m.is_active && m.origin_lat != null && m.origin_lng != null) {
      realOrigins.push({
        memberId: m.id,
        nickname: m.nickname,
        lat: m.origin_lat,
        lng: m.origin_lng,
      });
    }
  }
  if (realOrigins.length >= 2) {
    return { origins: realOrigins, usedFallback: false };
  }
  return { origins: [...FALLBACK_ORIGINS], usedFallback: true };
}

/**
 * Solve the multi-stage outing chain via Layered DP + OMP:
 * - Locked activities act as fixed anchors (1 option).
 * - Unlocked activities contribute their top-tied voted places (or all candidates with coords if no clear single winner).
 * - Only produces a recommendation when >= 1 unlocked stage has >= 2 competing places.
 */
export function solveActivitiesDp(
  activities: readonly ActivityItem[],
  places: readonly Place[],
  members: readonly SelfMember[],
  mode: FairnessMode = 'balanced',
): MultiStageOmpResult | null {
  const byId = new Map(places.map((p) => [p.id, p]));
  const ordered = sortActivities(activities);

  const stageActivityIds: string[] = [];
  const stages: Place[][] = [];
  let hasCompetingUnlockedStage = false;

  for (const act of ordered) {
    const actPlaces = act.placeIds
      .map((id) => byId.get(id))
      .filter((p): p is Place => Boolean(p && p.latitude != null && p.longitude != null));
    if (actPlaces.length === 0) continue;

    if (act.lockedPlaceId) {
      const locked = actPlaces.find((p) => p.id === act.lockedPlaceId);
      if (locked) {
        stageActivityIds.push(act.id);
        stages.push([locked]);
        continue;
      }
    }

    // Check tied top candidates if votes exist, otherwise keep all candidates in this activity
    const hasVotes = actPlaces.some((p) => p.upvotes + p.downvotes > 0);
    let stageCandidates = actPlaces;
    if (hasVotes) {
      const maxScore = Math.max(...actPlaces.map((p) => p.score));
      const topTied = actPlaces.filter((p) => p.score === maxScore);
      stageCandidates = topTied.length >= 2 ? topTied : topTied;
    }

    if (stageCandidates.length >= 2) {
      hasCompetingUnlockedStage = true;
    }

    stageActivityIds.push(act.id);
    stages.push(stageCandidates);
  }

  if (stages.length === 0 || !hasCompetingUnlockedStage) {
    return null;
  }

  const { origins, usedFallback } = extractOrigins(members);
  const { lambda, k } = FAIRNESS_PARAMS[mode];

  const best = runLayeredDp(stages, origins, lambda, k);
  if (!best) return null;

  const minSumBest = mode === 'minsum' ? best : runLayeredDp(stages, origins, 0.0, 1.0);
  const maxMinutes = minutesForKm(best.maxKm);
  const minSumMaxMinutes = minSumBest ? minutesForKm(minSumBest.maxKm) : null;
  const savedMinutesVsMinSum =
    minSumMaxMinutes !== null ? Math.max(0, minSumMaxMinutes - maxMinutes) : 0;

  const totalCombinations = stages.reduce((acc, s) => acc * s.length, 1);
  const endpointCombos = stages[0].length * stages[stages.length - 1].length;
  const prunedCombinations = stages.length >= 3 ? Math.max(0, totalCombinations - endpointCombos) : 0;

  const memberRoundTrips: MemberTripSummary[] = origins
    .map((o, idx) => {
      const km = best.distances[idx];
      return {
        memberId: o.memberId,
        nickname: o.nickname,
        km: Math.round(km * 10) / 10,
        minutes: minutesForKm(km),
      };
    })
    .sort((a, b) => b.minutes - a.minutes || b.km - a.km);

  return {
    stageActivityIds,
    recommendedPlaceIds: best.combo.map((p) => p.id),
    psi: Math.round(best.psi * 100) / 100,
    maxMinutes,
    totalKm: Math.round(best.totalKm * 10) / 10,
    minSumMaxMinutes,
    savedMinutesVsMinSum,
    totalCombinations,
    prunedCombinations,
    usedFallbackOrigins: usedFallback,
    memberRoundTrips,
  };
}
