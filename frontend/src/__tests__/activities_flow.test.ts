import { beforeEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import i18n from '../i18n';
import {
  assignPlaceToActivity,
  autoAssignPlaceToActivities,
  buildOmpStageInputs,
  defaultPresetForCategory,
  hasAnyLockedActivity,
  lockActivityPlace,
  poolPlaces,
  removeActivity,
  removePlaceFromActivity,
  reorderActivities,
  unlockActivity,
  type ActivityItem,
} from '../room/activities';
import { MultiStageOmpCard } from '../components/activities/MultiStageOmpCard';
import { ActivityTargetPicker } from '../components/activities/ActivityTargetPicker';
import { PlaceForm } from '../components/places/PlaceForm';
import { useActivityStore } from '../store/useActivityStore';
import { useAlgoStore } from '../store/useAlgoStore';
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
    useAlgoStore.getState().reset();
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

  it('buildOmpStageInputs giu hoat dong da chot lam moc va xac dinh chang canh tranh', () => {
    const acts: ActivityItem[] = [
      { id: 'a1', presetKey: 'dinner', order: 0, placeIds: ['p1', 'p2'], lockedPlaceId: null, optionalTime: null },
      { id: 'a2', presetKey: 'cafe', order: 1, placeIds: ['p3', 'p4'], lockedPlaceId: null, optionalTime: null },
      { id: 'a3', presetKey: 'hangout', order: 2, placeIds: ['p5'], lockedPlaceId: 'p5', optionalTime: null },
    ];

    const built = buildOmpStageInputs(acts, places);
    expect(built.hasCompetingStage).toBe(true);
    expect(built.stages).toEqual([
      { activity_id: 'a1', place_ids: ['p1', 'p2'], locked_place_id: null },
      { activity_id: 'a2', place_ids: ['p3', 'p4'], locked_place_id: null },
      { activity_id: 'a3', place_ids: ['p5'], locked_place_id: 'p5' },
    ]);

    const allLocked: ActivityItem[] = [
      { id: 'a1', presetKey: 'dinner', order: 0, placeIds: ['p1', 'p2'], lockedPlaceId: 'p1', optionalTime: null },
      { id: 'a3', presetKey: 'hangout', order: 1, placeIds: ['p5'], lockedPlaceId: 'p5', optionalTime: null },
    ];
    expect(buildOmpStageInputs(allLocked, places).hasCompetingStage).toBe(false);
  });

  it('shows a starting-point hint or a suggested outing without fairness controls', () => {
    const acts: ActivityItem[] = [
      { id: 'a1', presetKey: 'dinner', order: 0, placeIds: ['p1', 'p2'], lockedPlaceId: null, optionalTime: null },
      { id: 'a2', presetKey: 'cafe', order: 1, placeIds: ['p3', 'p4'], lockedPlaceId: null, optionalTime: null },
    ];

    // 1) 0 nguoi chia se vi tri -> NO_ORIGINS
    const htmlNoOrigins = renderToStaticMarkup(
      React.createElement(MultiStageOmpCard, {
        roomId: 'room-1',
        places,
        members: [],
        isHost: true,
        onLockChain: () => {},
        activities: acts,
        recommendation: {
          available: false,
          reason: 'NO_ORIGINS',
          origin_count: 0,
          excluded_member_count: 2,
          fairness_mode: 'balanced',
          params: { lambda: 1, k: 2 },
          stage_activity_ids: [],
          recommended_place_ids: [],
          saved_minutes_vs_minsum: 0,
          total_combinations: 0,
          pruned_combinations: 0,
          estimated: true,
          source: 'ESTIMATE',
          member_round_trips: [],
        },
      }),
    );
    expect(htmlNoOrigins).toContain('omp-no-origins-hint');

    // Một thành viên chia sẻ vị trí vẫn nhận được gợi ý.
    const htmlSingle = renderToStaticMarkup(
      React.createElement(MultiStageOmpCard, {
        roomId: 'room-1',
        places,
        members: [members[0]],
        isHost: true,
        onLockChain: () => {},
        activities: acts,
        recommendation: {
          available: true,
          reason: null,
          origin_count: 1,
          excluded_member_count: 1,
          fairness_mode: 'balanced',
          params: { lambda: 1, k: 2 },
          stage_activity_ids: ['a1', 'a2'],
          recommended_place_ids: ['p1', 'p3'],
          psi: 12.5,
          max_minutes: 25,
          total_km: 8.2,
          min_sum_max_minutes: 25,
          saved_minutes_vs_minsum: 0,
          total_combinations: 4,
          pruned_combinations: 0,
          estimated: true,
          source: 'ESTIMATE',
          member_round_trips: [{ member_id: 'm1', nickname: 'An', km: 8.2, minutes: 25, rank: 1, weight: 1 }],
        },
      }),
    );
    expect(htmlSingle).not.toContain('omp-single-origin-hint');
    const closedDetails = /<details\b(?![^>]*\sopen(?:\s|=|>))[^>]*>([\s\S]*?)<\/details>/;
    const singleDetails = htmlSingle.match(closedDetails)?.[1];
    expect(singleDetails).toContain(i18n.t('workspace.omp.whySummary'));
    expect(singleDetails).toMatch(/<strong[^>]*>An<\/strong>[\s\S]*25/);
    expect(htmlSingle).not.toContain('omp-mode-minsum');

    // Phút đi lại của người đi lâu nhất chỉ nằm trong phần giải thích.
    const htmlMulti = renderToStaticMarkup(
      React.createElement(MultiStageOmpCard, {
        roomId: 'room-1',
        places,
        members,
        isHost: true,
        onLockChain: () => {},
        activities: acts,
        recommendation: {
          available: true,
          reason: null,
          origin_count: 4,
          excluded_member_count: 0,
          fairness_mode: 'balanced',
          params: { lambda: 1, k: 2 },
          stage_activity_ids: ['a1', 'a2'],
          recommended_place_ids: ['p1', 'p3'],
          psi: 420.5,
          max_minutes: 32,
          total_km: 40.5,
          min_sum_max_minutes: 40,
          saved_minutes_vs_minsum: 8,
          total_combinations: 4,
          pruned_combinations: 0,
          estimated: false,
          source: 'VALHALLA',
          member_round_trips: members.map((m, idx) => ({
            member_id: m.id,
            nickname: m.nickname,
            km: 10 + idx,
            minutes: 20 + idx * 4,
            rank: idx + 1,
            weight: 1,
          })),
        },
      }),
    );
    expect(htmlMulti).not.toContain('omp-mode-');
    expect(htmlMulti).toContain('Quan Q1');
    expect(htmlMulti).toContain('omp-why-toggle');
    const multiDetails = htmlMulti.match(closedDetails)?.[1];
    expect(multiDetails).toMatch(/<strong[^>]*>Dung<\/strong>[\s\S]*32/);
    expect(htmlMulti).not.toContain('10 km');
    expect(htmlMulti).not.toContain('~32');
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

  it('uu tien hoat dong nguoi dung chon (preferredActivityId) ke ca khi WS da auto-xep truoc do', () => {
    const foodA: Place = { ...places[0], id: 'f-explicit', category: 'FOOD' };
    let acts: ActivityItem[] = [
      { id: 'a-dinner', presetKey: 'dinner', order: 0, placeIds: [], lockedPlaceId: null, optionalTime: null },
      { id: 'a-cafe', presetKey: 'cafe', order: 1, placeIds: [], lockedPlaceId: null, optionalTime: null },
    ];

    // Simulate WS PLACE_ADDED racing ahead and auto-assigning FOOD -> dinner
    acts = autoAssignPlaceToActivities(acts, foodA);
    expect(acts.find((a) => a.id === 'a-dinner')?.placeIds).toEqual(['f-explicit']);
    expect(acts.find((a) => a.id === 'a-cafe')?.placeIds).toEqual([]);

    // Explicit user choice for Cafe must move it out of dinner and into cafe
    acts = autoAssignPlaceToActivities(acts, foodA, 'a-cafe');
    expect(acts.find((a) => a.id === 'a-dinner')?.placeIds).toEqual([]);
    expect(acts.find((a) => a.id === 'a-cafe')?.placeIds).toEqual(['f-explicit']);

    // Pending target activity prevents WS initForRoom race from creating a ghost guessed activity
    useActivityStore.getState().initForRoom('room-race', []);
    const customCafe = useActivityStore.getState().addActivity({ presetKey: 'cafe' });
    useActivityStore.getState().setPendingTargetActivity(customCafe.id);
    useActivityStore.getState().initForRoom('room-race', [foodA]);
    expect(useActivityStore.getState().activities.map((a) => a.presetKey)).toEqual(['cafe']);
    expect(useActivityStore.getState().activities[0].placeIds).toEqual(['f-explicit']);
    useActivityStore.getState().setPendingTargetActivity(null);

    // ActivityTargetPicker renders quick-create presets, custom input, and error alert cleanly
    const html = renderToStaticMarkup(
      React.createElement(ActivityTargetPicker, {
        selectedId: null,
        onSelect: () => {},
        error: 'Pick an activity first',
      }),
    );
    expect(html).toContain('activity-target-picker');
    expect(html).toContain('activity-pick-preset-dinner');
    expect(html).toContain('activity-pick-preset-cafe');
    expect(html).toContain('activity-pick-custom-input');
    expect(html).toContain('Pick an activity first');

    // PlaceForm opened from global "+ Add place" shows Activity stop picker with nothing pre-selected
    const globalFormHtml = renderToStaticMarkup(
      React.createElement(PlaceForm, {
        isOpen: true,
        onClose: () => {},
        roomId: 'room-race',
        initialActivityId: null,
      }),
    );
    expect(globalFormHtml).toContain('place-form-activity-picker');
    expect(globalFormHtml).not.toContain('aria-checked="true"');
    expect(globalFormHtml).not.toContain('place-category-select');

    // PlaceForm opened from per-activity "+ Add spot" hides the Activity stop picker completely
    const lockedFormHtml = renderToStaticMarkup(
      React.createElement(PlaceForm, {
        isOpen: true,
        onClose: () => {},
        roomId: 'room-race',
        initialActivityId: customCafe.id,
      }),
    );
    expect(lockedFormHtml).not.toContain('place-form-activity-picker');
  });

  it('syncs empty activities created by another member via remoteActivities and applyRemoteActivities', () => {
    useActivityStore.getState().reset();
    const remoteEmpty = [
      {
        id: 'act-remote-1',
        presetKey: 'dinner' as const,
        order: 0,
        placeIds: [],
        lockedPlaceId: null,
        optionalTime: null,
      },
      {
        id: 'act-remote-2',
        presetKey: 'cafe' as const,
        order: 1,
        placeIds: [],
        lockedPlaceId: null,
        optionalTime: null,
      },
    ];

    // User B vào phòng mới (chưa có quán nào) nhận ngay 2 chặng trống từ server
    useActivityStore.getState().initForRoom('room-sync-empty', [], remoteEmpty);
    expect(useActivityStore.getState().activities.map((a) => a.presetKey)).toEqual(['dinner', 'cafe']);
    expect(useActivityStore.getState().activities.every((a) => a.placeIds.length === 0)).toBe(true);

    // User A thêm chặng custom mới qua WebSocket ACTIVITIES_UPDATED → User B thấy ngay lập tức
    useActivityStore.getState().applyRemoteActivities('room-sync-empty', [
      ...remoteEmpty,
      {
        id: 'act-remote-3',
        customTitle: 'Late supper',
        order: 2,
        placeIds: [],
        lockedPlaceId: null,
        optionalTime: null,
      },
    ]);
    expect(useActivityStore.getState().activities).toHaveLength(3);
    expect(useActivityStore.getState().activities[2].customTitle).toBe('Late supper');
  });
});
