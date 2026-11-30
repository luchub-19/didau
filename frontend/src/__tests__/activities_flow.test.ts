import { beforeEach, describe, expect, it } from 'vitest';
import {
  assignPlaceToActivity,
  autoAssignPlaceToActivities,
  defaultPresetForCategory,
  hasAnyLockedActivity,
  lockActivityPlace,
  poolPlaces,
  removeActivity,
  removePlaceFromActivity,
  reorderActivities,
  solveActivitiesDp,
  unlockActivity,
  type ActivityItem,
} from '../room/activities';
import { useActivityStore } from '../store/useActivityStore';
import type { Place, SelfMember } from '../types';

function makePlace(id: string, name: string, lat: number, lng: number, score = 0, upvotes = 0): Place {
  return {
    id,
    room_id: 'room-1',
    submitted_by_id: 'm1',
    name,
    latitude: lat,
    longitude: lng,
    category: 'FOOD',
    status: 'VOTING',
    estimated_cost: 60000,
    upvotes,
    downvotes: 0,
    score,
    current_user_vote: 0,
    created_at: '2026-11-29T10:00:00Z',
  };
}

function makeMember(id: string, nickname: string, lat: number, lng: number): SelfMember {
  return {
    id,
    room_id: 'room-1',
    nickname,
    role: 'MEMBER',
    is_active: true,
    has_origin: true,
    origin_lat: lat,
    origin_lng: lng,
    joined_at: '2026-11-29T10:00:00Z',
  };
}

describe('Kho Quan -> Chuoi Hoat Dong -> OMP + Layered DP', () => {
  beforeEach(() => {
    useActivityStore.getState().reset();
  });

  const places: Place[] = [
    makePlace('p1', 'Quan Q1', 10.7769, 106.7009, 3, 3),
    makePlace('p2', 'Quan Q7', 10.729, 106.718, 3, 3),
    makePlace('p3', 'Cafe Binh Thanh', 10.805, 106.707, 2, 2),
    makePlace('p4', 'Cafe Thu Duc', 10.848, 106.771, 2, 2),
    makePlace('p5', 'Rap Phim Q3', 10.782, 106.688, 0, 0),
  ];

  const members: SelfMember[] = [
    makeMember('m1', 'An', 10.7769, 106.7009),
    makeMember('m2', 'Binh', 10.805, 106.707),
    makeMember('m3', 'Cuong', 10.785, 106.682),
    makeMember('m4', 'Dung', 10.715, 106.735), // Outlier Q7/Nha Be
  ];

  it('quan keo vao Hoat dong thi bien mat khoi Kho, go ra hoac xoa Hoat dong thi quay lai Kho', () => {
    let acts: ActivityItem[] = [
      { id: 'a1', presetKey: 'dinner', order: 0, placeIds: [], lockedPlaceId: null, optionalTime: null },
      { id: 'a2', presetKey: 'cafe', order: 1, placeIds: [], lockedPlaceId: null, optionalTime: null },
    ];

    expect(poolPlaces(places, acts).map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);

    acts = assignPlaceToActivity(acts, 'p1', 'a1');
    acts = assignPlaceToActivity(acts, 'p2', 'a1');
    acts = assignPlaceToActivity(acts, 'p3', 'a2');
    expect(poolPlaces(places, acts).map((p) => p.id)).toEqual(['p4', 'p5']);

    // Move p1 from a1 -> a2: stays out of pool, only in a2
    acts = assignPlaceToActivity(acts, 'p1', 'a2');
    expect(acts.find((a) => a.id === 'a1')?.placeIds).toEqual(['p2']);
    expect(acts.find((a) => a.id === 'a2')?.placeIds).toEqual(['p3', 'p1']);
    expect(poolPlaces(places, acts).map((p) => p.id)).toEqual(['p4', 'p5']);

    // Return p1 to pool
    acts = removePlaceFromActivity(acts, 'p1', 'a2');
    expect(poolPlaces(places, acts).map((p) => p.id)).toEqual(['p1', 'p4', 'p5']);

    // Delete activity a2 returns remaining p3 to pool
    acts = removeActivity(acts, 'a2');
    expect(poolPlaces(places, acts).map((p) => p.id)).toEqual(['p1', 'p3', 'p4', 'p5']);
  });

  it('chot doc lap tung Hoat dong va cho phep mo lai binh chon khong khoa phong', () => {
    let acts: ActivityItem[] = [
      { id: 'a1', presetKey: 'dinner', order: 0, placeIds: ['p1', 'p2'], lockedPlaceId: null, optionalTime: null },
      { id: 'a2', presetKey: 'cafe', order: 1, placeIds: ['p3', 'p4'], lockedPlaceId: null, optionalTime: null },
    ];

    expect(hasAnyLockedActivity(acts)).toBe(false);
    acts = lockActivityPlace(acts, 'a1', 'p1');
    expect(hasAnyLockedActivity(acts)).toBe(true);
    expect(acts[0].lockedPlaceId).toBe('p1');
    expect(acts[1].lockedPlaceId).toBeNull();

    acts = unlockActivity(acts, 'a1');
    expect(hasAnyLockedActivity(acts)).toBe(false);
    expect(acts[0].lockedPlaceId).toBeNull();

    acts = reorderActivities(acts, 0, 1);
    expect(acts.map((a) => a.id)).toEqual(['a2', 'a1']);
    expect(acts.map((a) => a.order)).toEqual([0, 1]);
  });

  it('solveActivitiesDp giu hoat dong da chot lam moc va cat tia nhanh toi uu da chang', () => {
    const acts: ActivityItem[] = [
      { id: 'a1', presetKey: 'dinner', order: 0, placeIds: ['p1', 'p2'], lockedPlaceId: null, optionalTime: null },
      { id: 'a2', presetKey: 'cafe', order: 1, placeIds: ['p3', 'p4'], lockedPlaceId: null, optionalTime: null },
      { id: 'a3', presetKey: 'hangout', order: 2, placeIds: ['p5'], lockedPlaceId: 'p5', optionalTime: null },
    ];

    const resBalanced = solveActivitiesDp(acts, places, members, 'balanced');
    expect(resBalanced).not.toBeNull();
    expect(resBalanced!.stageActivityIds).toEqual(['a1', 'a2', 'a3']);
    // a3 locked at p5 must always be chosen
    expect(resBalanced!.recommendedPlaceIds[2]).toBe('p5');
    // 2 x 2 x 1 = 4 combinations total, endpoints = 2 x 1 = 2 => pruned 2
    expect(resBalanced!.totalCombinations).toBe(4);
    expect(resBalanced!.prunedCombinations).toBe(2);
    expect(resBalanced!.usedFallbackOrigins).toBe(false);

    const resMinSum = solveActivitiesDp(acts, places, members, 'minsum');
    const resMinMax = solveActivitiesDp(acts, places, members, 'minmax');
    expect(resMinSum).not.toBeNull();
    expect(resMinMax).not.toBeNull();
    expect(resMinMax!.maxMinutes).toBeLessThanOrEqual(resMinSum!.maxMinutes);
  });

  it('useActivityStore quan ly so ghi chu theo tung quan va luu tru sach', () => {
    useActivityStore.getState().initForRoom('room-custom', places);
    useActivityStore.getState().addNote({
      placeId: 'p1',
      memberId: 'm1',
      nickname: 'An',
      content: 'Quan nay co cho gui xe rong',
    });
    useActivityStore.getState().addNote({
      placeId: 'p2',
      memberId: 'm2',
      nickname: 'Binh',
      content: 'Hoi dong vao cuoi tuan',
    });

    const p1Notes = useActivityStore.getState().notes.filter((n) => n.placeId === 'p1');
    expect(p1Notes).toHaveLength(1);
    expect(p1Notes[0].content).toBe('Quan nay co cho gui xe rong');

    useActivityStore.getState().deleteNote(p1Notes[0].id);
    expect(useActivityStore.getState().notes.filter((n) => n.placeId === 'p1')).toHaveLength(0);
    expect(useActivityStore.getState().notes.filter((n) => n.placeId === 'p2')).toHaveLength(1);
  });

  it('tu dong xep quan theo chuc nang (category) vao dung hoat dong va khong hoi sinh chang da xoa', () => {
    expect(defaultPresetForCategory('FOOD')).toBe('dinner');
    expect(defaultPresetForCategory('DRINK')).toBe('cafe');
    expect(defaultPresetForCategory('ENTERTAINMENT')).toBe('hangout');
    expect(defaultPresetForCategory('SIGHTSEEING')).toBe('sightseeing');
    expect(defaultPresetForCategory('SHOPPING')).toBe('shopping');
    expect(defaultPresetForCategory('ACCOMMODATION')).toBe('stay');
    expect(defaultPresetForCategory('OTHER')).toBe('other');

    const foodA: Place = { ...places[0], id: 'f1', category: 'FOOD' };
    const cafeA: Place = { ...places[2], id: 'd1', category: 'DRINK' };
    const stayA: Place = { ...places[4], id: 's1', category: 'ACCOMMODATION' };

    let list: ActivityItem[] = [];
    list = autoAssignPlaceToActivities(list, foodA);
    list = autoAssignPlaceToActivities(list, cafeA);
    list = autoAssignPlaceToActivities(list, stayA);
    expect(list.map((a) => a.presetKey)).toEqual(['dinner', 'cafe', 'stay']);

    // New room initializes and routes unseen places automatically
    useActivityStore.getState().initForRoom('room-autoroute', [foodA, cafeA]);
    expect(useActivityStore.getState().activities.map((a) => a.presetKey)).toEqual(['dinner', 'cafe']);

    // Explicitly deleting Cafe does not resurrect it on re-sync; instead cafeA sits unassigned until reassigned
    const cafeAct = useActivityStore.getState().activities.find((a) => a.presetKey === 'cafe')!;
    useActivityStore.getState().deleteActivity(cafeAct.id);
    useActivityStore.getState().initForRoom('room-autoroute', [foodA, cafeA]);
    expect(useActivityStore.getState().activities.map((a) => a.presetKey)).toEqual(['dinner']);

    // Genuinely new place (e.g. from Map POI) still auto-routes to its matching activity
    useActivityStore.getState().initForRoom('room-autoroute', [foodA, cafeA, stayA]);
    expect(useActivityStore.getState().activities.map((a) => a.presetKey)).toEqual(['dinner', 'stay']);
  });
});
