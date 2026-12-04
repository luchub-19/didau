import { http, HttpResponse } from 'msw';
import type {
  AutoPlanApplyRequest,
  AutoPlanPreviewRequest,
  BulkUpdateScheduleRequest,
  CreatePlaceRequest,
  CreateReviewRequest,
  CreateRoomRequest,
  CreateScheduleItemRequest,
  GoogleMatchRequest,
  JoinRoomRequest,
  Member,
  OriginVisibility,
  FeasibilityLeg,
  OmpMemberTrip,
  OmpRecommendRequest,
  OmpRecommendResponse,
  Place,
  PlaceCategory,
  PlaceReview,
  Poi,
  Room,
  ScheduleFeasibility,
  ScheduleItem,
  SelfMember,
  ChainRoutes,
  MyRoutes,
  RouteLeg,
  ScheduleRoutes,
  UpdateMyOriginRequest,
  VoteRequest,
} from '../types';
import { encodePolyline } from '../components/algo/polyline';
import {
  MOCK_HOST_TOKEN,
  mockConflicts,
  mockGuestMember,
  mockHostMember,
  mockPlaces,
  mockPois,
  mockReviews,
  mockRoom,
  mockScheduleItems,
} from './mockData';

// In-memory mock database state
let currentRoom: Room = { ...mockRoom };
let membersList: Member[] = [{ ...mockHostMember }, { ...mockGuestMember }];
let placesList: Place[] = mockPlaces.map((p) => ({ ...p }));
let scheduleList: ScheduleItem[] = mockScheduleItems.map((s) => ({ ...s }));
let conflictsList: typeof mockConflicts = [...mockConflicts];
let reviewsList: PlaceReview[] = mockReviews.map((r) => ({ ...r }));
const googleLinks: Map<string, string | null> = new Map();

// CR-13: số phiên bản trạng thái phòng — tăng 1 ở mỗi thay đổi (như backend), trả qua header
// `X-State-Version` và trường `state_version` của phòng.
let stateVersion = 0;
// Ảnh chat ở chế độ mock: giữ trong bộ nhớ theo id
const chatImages = new Map<string, Blob>();
// CR-11: vị trí xuất phát riêng của từng thành viên (chỉ chính chủ đọc được toạ độ)
const memberOrigins: Map<string, { lat: number; lng: number }> = new Map();
const memberVisibility: Map<string, OriginVisibility> = new Map();
// Ánh xạ token động (phòng tạo mới / thành viên mới tham gia) -> member.id
const tokenToMemberId: Map<string, string> = new Map();

function bumpStateVersion(): number {
  stateVersion += 1;
  currentRoom = { ...currentRoom, state_version: stateVersion };
  return stateVersion;
}

function versionHeaders(): Record<string, string> {
  return { 'X-State-Version': String(stateVersion) };
}

/** Thành viên ứng với token trong mock (ưu tiên token đã đăng ký, fallback token mẫu cho test cũ). */
function memberForToken(token: string | null): Member {
  if (token) {
    const mappedId = tokenToMemberId.get(token);
    if (mappedId) {
      const matched = membersList.find((m) => m.id === mappedId);
      if (matched) return matched;
    }
  }
  return token === MOCK_HOST_TOKEN
    ? (membersList.find((m) => m.role === 'HOST') ?? mockHostMember)
    : (membersList.find((m) => m.role === 'MEMBER') ?? mockGuestMember);
}

function isHostToken(token: string | null): boolean {
  if (!token) return false;
  return memberForToken(token).role === 'HOST';
}

function mockPublicOrigin(memberId: string, origin: LatLngPoint | undefined, vis: OriginVisibility) {
  if (!origin || vis === 'HIDDEN') return { public_origin_lat: null, public_origin_lng: null };
  if (vis === 'EXACT') return { public_origin_lat: origin.lat, public_origin_lng: origin.lng };
  let hash = 0;
  for (let i = 0; i < memberId.length; i++) hash = (hash * 31 + memberId.charCodeAt(i)) >>> 0;
  const angle = ((hash % 360) * Math.PI) / 180;
  const distKm = 0.6;
  const dlat = (distKm * Math.cos(angle)) / 111.32;
  const dlng = (distKm * Math.sin(angle)) / (111.32 * Math.max(0.2, Math.cos((origin.lat * Math.PI) / 180)));
  return {
    public_origin_lat: Number((origin.lat + dlat).toFixed(4)),
    public_origin_lng: Number((origin.lng + dlng).toFixed(4)),
  };
}

function toSelfMember(member: Member): SelfMember {
  const origin = memberOrigins.get(member.id);
  const vis: OriginVisibility = memberVisibility.get(member.id) ?? member.origin_visibility ?? 'HIDDEN';
  const pub = mockPublicOrigin(member.id, origin, vis);
  return {
    ...member,
    has_origin: origin !== undefined,
    origin_visibility: vis,
    ...pub,
    origin_lat: origin?.lat ?? null,
    origin_lng: origin?.lng ?? null,
  };
}

function unauthorized() {
  return HttpResponse.json(
    { error: { code: 'UNAUTHORIZED', message: 'Thiếu header xác thực X-Member-Token.' } },
    { status: 401 },
  );
}

type LatLngPoint = { lat: number; lng: number };

function mockKm(a: LatLngPoint, b: LatLngPoint): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Trung bình vector trên mặt cầu (ALGORITHMS §3), làm tròn 3 chữ số. */
function mockGroupCenter(points: LatLngPoint[]): LatLngPoint {
  let x = 0;
  let y = 0;
  let z = 0;
  for (const p of points) {
    const phi = (p.lat * Math.PI) / 180;
    const lam = (p.lng * Math.PI) / 180;
    x += Math.cos(phi) * Math.cos(lam);
    y += Math.cos(phi) * Math.sin(lam);
    z += Math.sin(phi);
  }
  const round3 = (n: number) => Math.round(n * 1000) / 1000;
  return {
    lat: round3((Math.atan2(z, Math.hypot(x, y)) * 180) / Math.PI),
    lng: round3((Math.atan2(y, x) * 180) / Math.PI),
  };
}

/* ---------- T1.4: OMP + Layered DP đa chặng (ước lượng 25 km/h) ---------- */

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const mockKmEst = (a: LatLngPoint, b: LatLngPoint) => mockKm(a, b) * 1.3;
const mockMin = (km: number) => Math.ceil(Math.round((km / 25) * 60 * 1e6) / 1e6);
const coordOfPlace = (p: Place): LatLngPoint | null =>
  p.latitude != null && p.longitude != null ? { lat: p.latitude, lng: p.longitude } : null;
const placeScore = (p: Place) => p.score ?? (p.upvotes ?? 0) - (p.downvotes ?? 0);

/** Đường giả dạng chữ L (đi dọc rồi ngang) để bản đồ có "đường thật" khi chạy mock; mã hoá polyline độ chính xác 6. */
function mockShape(a: LatLngPoint, b: LatLngPoint, latFirst: boolean): string {
  const corner = latFirst ? { lat: b.lat, lng: a.lng } : { lat: a.lat, lng: b.lng };
  const pts: [number, number][] = [];
  const seg = (p: LatLngPoint, q: LatLngPoint) => {
    for (let i = 0; i < 6; i++) pts.push([p.lng + ((q.lng - p.lng) * i) / 6, p.lat + ((q.lat - p.lat) * i) / 6]);
  };
  seg(a, corner);
  seg(corner, b);
  pts.push([b.lng, b.lat]);
  return encodePolyline(pts);
}

/** Một chiều đường giả (km/phút ước lượng + shape chữ L) dùng cho routes/me và routes/me/chain. */
const mockRouteLeg = (a: LatLngPoint, b: LatLngPoint, latFirst: boolean): RouteLeg => {
  const km = mockKmEst(a, b);
  return { km: round3(km), minutes: mockMin(km), shape: mockShape(a, b, latFirst), source: 'VALHALLA' };
};

const MOCK_OMP_PARAMS: Record<OmpRecommendRequest['fairness_mode'], { lambda: number; k: number }> = {
  minsum: { lambda: 0, k: 1 },
  balanced: { lambda: 1, k: 2 },
  minmax: { lambda: 2, k: 3 },
};

function mockRecommendOmp(body: OmpRecommendRequest): OmpRecommendResponse {
  const mode = body.fairness_mode ?? 'balanced';
  const params = MOCK_OMP_PARAMS[mode];
  const byId = new Map(placesList.map((p) => [p.id, p]));
  const stageActivityIds: string[] = [];
  const stages: Place[][] = [];
  let hasCompeting = false;
  let sawPlace = false;

  for (const st of body.stages ?? []) {
    const raw = st.place_ids.map((id) => byId.get(id)).filter((p): p is Place => Boolean(p));
    if (raw.length > 0) sawPlace = true;
    const withCoords = raw.filter((p) => p.latitude != null && p.longitude != null);
    if (withCoords.length === 0) continue;
    if (st.locked_place_id) {
      const locked = withCoords.find((p) => p.id === st.locked_place_id);
      if (locked) {
        stageActivityIds.push(st.activity_id);
        stages.push([locked]);
        continue;
      }
    }
    const hasVotes = withCoords.some((p) => (p.upvotes ?? 0) + (p.downvotes ?? 0) > 0);
    let cands = withCoords;
    if (hasVotes) {
      const top = Math.max(...withCoords.map(placeScore));
      cands = withCoords.filter((p) => placeScore(p) === top);
    }
    if (cands.length >= 2) hasCompeting = true;
    stageActivityIds.push(st.activity_id);
    stages.push(cands);
  }

  if (stages.length === 0) {
    return {
      available: false,
      reason: sawPlace ? 'NO_PLACE_COORDS' : 'NO_COMPETING_STAGE',
      origin_count: 0,
      excluded_member_count: 0,
      fairness_mode: mode,
      params,
      stage_activity_ids: [],
      recommended_place_ids: [],
      saved_minutes_vs_minsum: 0,
      total_combinations: 0,
      pruned_combinations: 0,
      estimated: true,
      source: 'ESTIMATE',
      member_round_trips: [],
    };
  }
  if (!hasCompeting) {
    return {
      available: false,
      reason: 'NO_COMPETING_STAGE',
      origin_count: 0,
      excluded_member_count: 0,
      fairness_mode: mode,
      params,
      stage_activity_ids: [],
      recommended_place_ids: [],
      saved_minutes_vs_minsum: 0,
      total_combinations: 0,
      pruned_combinations: 0,
      estimated: true,
      source: 'ESTIMATE',
      member_round_trips: [],
    };
  }

  const origins = membersList.flatMap((m) => {
    const o = memberOrigins.get(m.id);
    return o ? [{ m, o }] : [];
  });
  const excluded = membersList.filter((m) => m.is_active).length - origins.length;
  if (origins.length === 0) {
    return {
      available: false,
      reason: 'NO_ORIGINS',
      origin_count: 0,
      excluded_member_count: Math.max(0, excluded),
      fairness_mode: mode,
      params,
      stage_activity_ids: [],
      recommended_place_ids: [],
      saved_minutes_vs_minsum: 0,
      total_combinations: 0,
      pruned_combinations: 0,
      estimated: true,
      source: 'ESTIMATE',
      member_round_trips: [],
    };
  }

  const solve = (lam: number, k: number) => {
    const n = origins.length;
    const weights = Array.from({ length: n }, (_, r) => (n <= 1 ? 1 : 1 + (lam * r) / (n - 1)));
    let best: { combo: Place[]; psi: number; maxKm: number; totalKm: number; dists: number[]; mins: number[] } | null = null;
    for (let i1 = 0; i1 < stages[0].length; i1++) {
      let chain = new Map<number, { midKm: number; midMin: number; path: number[] }>([[i1, { midKm: 0, midMin: 0, path: [i1] }]]);
      for (let t = 1; t < stages.length; t++) {
        const nxt = new Map<number, { midKm: number; midMin: number; path: number[] }>();
        for (let iv = 0; iv < stages[t].length; iv++) {
          const vc = coordOfPlace(stages[t][iv])!;
          let pick: { midKm: number; midMin: number; path: number[] } | null = null;
          for (const [iu, prev] of chain) {
            const uc = coordOfPlace(stages[t - 1][iu])!;
            const km = mockKmEst(uc, vc);
            const cand = { midKm: prev.midKm + km, midMin: prev.midMin + mockMin(km), path: [...prev.path, iv] };
            if (!pick || cand.midKm < pick.midKm - 1e-9) pick = cand;
          }
          if (pick) nxt.set(iv, pick);
        }
        chain = nxt;
      }
      for (const entry of chain.values()) {
        const combo = entry.path.map((idx, stIdx) => stages[stIdx][idx]);
        const c0 = coordOfPlace(combo[0])!;
        const cK = coordOfPlace(combo[combo.length - 1])!;
        const dists = origins.map(({ o }) => mockKmEst(o, c0) + entry.midKm + mockKmEst(cK, o));
        const mins = origins.map(({ o }) => mockMin(mockKmEst(o, c0)) + entry.midMin + mockMin(mockKmEst(cK, o)));
        const sortedCosts = dists.map((d) => (d <= 0 ? 0 : d ** k)).sort((a, b) => a - b);
        const psi = sortedCosts.reduce((s, c, idx) => s + weights[idx] * c, 0);
        const maxKm = Math.max(...dists);
        const totalKm = dists.reduce((s, d) => s + d, 0);
        if (!best || psi < best.psi - 1e-9 || (Math.abs(psi - best.psi) <= 1e-9 && maxKm < best.maxKm - 1e-9)) {
          best = { combo, psi, maxKm, totalKm, dists, mins };
        }
      }
    }
    return best!;
  };

  const best = solve(params.lambda, params.k);
  const maxMinutes = Math.max(...best.mins);
  const minSumMax = mode !== 'minsum' && origins.length >= 2 ? Math.max(...solve(0, 1).mins) : maxMinutes;
  const savedMinutes = Math.max(0, minSumMax - maxMinutes);
  const n = origins.length;
  const weights = Array.from({ length: n }, (_, r) => (n <= 1 ? 1 : 1 + (params.lambda * r) / (n - 1)));
  const costOrder = origins.map((_, i) => i).sort((a, b) => best.dists[a] - best.dists[b]);
  const rankMap = new Map(costOrder.map((idx, r) => [idx, { rank: r + 1, weight: weights[r] }]));
  const memberTrips: OmpMemberTrip[] = origins
    .map(({ m }, i) => ({
      member_id: m.id,
      nickname: m.nickname,
      km: Math.round(best.dists[i] * 10) / 10,
      minutes: best.mins[i],
      rank: rankMap.get(i)!.rank,
      weight: round3(rankMap.get(i)!.weight),
    }))
    .sort((a, b) => b.minutes - a.minutes || b.km - a.km);

  const totalCombos = stages.reduce((acc, s) => acc * s.length, 1);
  const pruned = stages.length >= 3 ? Math.max(0, totalCombos - stages[0].length * stages[stages.length - 1].length) : 0;

  return {
    available: true,
    reason: null,
    origin_count: origins.length,
    excluded_member_count: Math.max(0, excluded),
    fairness_mode: mode,
    params,
    stage_activity_ids: stageActivityIds,
    recommended_place_ids: best.combo.map((p) => p.id),
    psi: round3(best.psi),
    max_minutes: maxMinutes,
    total_km: Math.round(best.totalKm * 10) / 10,
    min_sum_max_minutes: minSumMax,
    saved_minutes_vs_minsum: savedMinutes,
    total_combinations: totalCombos,
    pruned_combinations: pruned,
    estimated: true,
    source: 'ESTIMATE',
    member_round_trips: memberTrips,
  };
}

// ── CR-12 phần 2 (T-87): ALGO-03 khả thi lịch — cùng luật với backend (ước lượng 25 km/h) ──
function mockLeg(a: LatLngPoint, b: LatLngPoint): { minutes: number; distance_km: number } {
  const km = mockKm(a, b) * 1.3;
  return { minutes: Math.ceil(Math.round((km / 25) * 60 * 1e6) / 1e6), distance_km: km };
}

/** Thứ Hai–Sáu và rời đi trong [16:30, 19:30) → biên 50%, còn lại 25%; sàn 5′. */
function mockMargin(eta: number, departMinute: number, eventDate: string, dayOffset = 0): number {
  const [y, m, d] = eventDate.split('-').map(Number);
  const wd = new Date(y, m - 1, d + dayOffset).getDay();
  const peak = wd >= 1 && wd <= 5 && departMinute % 1440 >= 990 && departMinute % 1440 < 1170;
  return Math.max(5, Math.ceil(Math.round(eta * (peak ? 0.5 : 0.25) * 1e6) / 1e6));
}

/** ALGO-03: tổng kế hoạch của ngày phòng (`day_offset = 0`). */
function mockFeasibility(): ScheduleFeasibility {
  const start = currentRoom.start_minute ?? 1020;
  const end = currentRoom.end_minute ?? 1380;
  const items = scheduleList
    .filter((s) => (s.day_offset ?? 0) === 0)
    .sort((a, b) => a.start_minute - b.start_minute || a.order_index - b.order_index);
  const coordOf = (s: ScheduleItem) => {
    const p = placesList.find((x) => x.id === s.place_id);
    return p && p.latitude != null && p.longitude != null ? { lat: p.latitude, lng: p.longitude } : null;
  };
  const legs: FeasibilityLeg[] = [];
  let unknown = 0;
  for (let i = 0; i + 1 < items.length; i++) {
    const a = coordOf(items[i]);
    const b = coordOf(items[i + 1]);
    if (!a || !b) {
      unknown++;
      continue;
    }
    const leg = mockLeg(a, b);
    const gap = items[i + 1].start_minute - items[i].end_minute;
    const still = leg.minutes <= 0 && leg.distance_km <= 0;
    const margin = still ? 0 : mockMargin(leg.minutes, items[i].end_minute, currentRoom.event_date);
    const buffer = still ? 0 : 5;
    const slack = gap - (leg.minutes + margin + buffer);
    const [y, m, d] = currentRoom.event_date.split('-').map(Number);
    const wd = new Date(y, m - 1, d).getDay();
    legs.push({
      from_item_id: items[i].id,
      to_item_id: items[i + 1].id,
      eta_min: leg.minutes,
      margin_min: margin,
      buffer_min: buffer,
      gap_min: gap,
      slack_min: slack,
      distance_km: Math.round(leg.distance_km * 1000) / 1000,
      risk: slack >= 0 ? 'SAFE' : gap >= leg.minutes ? 'SOFT_CONFLICT' : 'HIGH_RISK',
      peak: wd >= 1 && wd <= 5 && items[i].end_minute >= 990 && items[i].end_minute < 1170,
      source: 'ESTIMATE',
    });
  }
  const window = end > start ? end - start : end + 1440 - start;
  const required =
    items.reduce((acc, s) => acc + Math.max(0, s.end_minute - s.start_minute), 0) +
    legs.reduce((acc, l) => acc + l.eta_min + l.margin_min + l.buffer_min, 0);
  return {
    window_min: window,
    required_total_min: required,
    buffer_total_min: window - required,
    is_feasible: window - required >= 0 && legs.every((l) => l.risk !== 'HIGH_RISK'),
    legs,
    estimated: legs.length > 0,
    item_count: items.length,
    unknown_leg_count: unknown,
  };
}

export function resetMockDb(): void {
  stateVersion = 0;
  memberOrigins.clear();
  tokenToMemberId.clear();
  currentRoom = { ...mockRoom };
  membersList = [{ ...mockHostMember }, { ...mockGuestMember }];
  placesList = mockPlaces.map((p) => ({ ...p }));
  scheduleList = mockScheduleItems.map((s) => ({ ...s }));
  conflictsList = [...mockConflicts];
  reviewsList = mockReviews.map((r) => ({ ...r }));
  googleLinks.clear();
}


// Helper auto-category detection for mock
function detectMockCategory(name: string): PlaceCategory {
  const lower = name.toLowerCase();
  if (
    lower.includes('cà phê') ||
    lower.includes('cafe') ||
    lower.includes('trà') ||
    lower.includes('bar')
  ) {
    return 'DRINK';
  }
  if (
    lower.includes('cơm') ||
    lower.includes('phở') ||
    lower.includes('bún') ||
    lower.includes('ăn') ||
    lower.includes('bánh')
  ) {
    return 'FOOD';
  }
  if (
    lower.includes('cgv') ||
    lower.includes('phim') ||
    lower.includes('karaoke') ||
    lower.includes('bida')
  ) {
    return 'ENTERTAINMENT';
  }
  if (
    lower.includes('khách sạn') ||
    lower.includes('hotel') ||
    lower.includes('homestay')
  ) {
    return 'ACCOMMODATION';
  }
  if (
    lower.includes('chợ') ||
    lower.includes('mall') ||
    lower.includes('siêu thị')
  ) {
    return 'SHOPPING';
  }
  return 'OTHER';
}

function removeVietnameseTones(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((R * c).toFixed(2));
}

export const handlers = [
  // 1. Tạo phòng mới
  http.post('*/api/v1/rooms', async ({ request }) => {
    const body = (await request.json()) as CreateRoomRequest;
    const roomId = crypto.randomUUID();
    const memberId = crypto.randomUUID();
    const token = crypto.randomUUID();

    currentRoom = {
      id: roomId,
      code: 'NEW' + Math.floor(100 + Math.random() * 900),
      title: body.title,
      description: body.description ?? null,
      event_date: body.event_date,
      status: 'PLANNING',
      tie_break_strategy: body.tie_break_strategy ?? 'EARLIEST_SUBMISSION',
      budget_limit: body.budget_limit ?? null,
      // CR-14: phòng mới mặc định 2 quán/người; gửi null tường minh = không giới hạn
      max_places_per_member:
        'max_places_per_member' in body ? (body.max_places_per_member ?? null) : 2,
      state_version: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    stateVersion = 0;
    memberOrigins.clear();
    tokenToMemberId.clear();

    const host: Member = {
      id: memberId,
      room_id: roomId,
      nickname: body.creator_nickname,
      avatar_url: body.creator_avatar_url ?? null,
      role: 'HOST',
      is_active: true,
      has_origin: false,
      joined_at: new Date().toISOString(),
    };

    membersList = [host];
    tokenToMemberId.set(token, host.id);
    placesList = [];
    scheduleList = [];

    return HttpResponse.json(
      {
        room: currentRoom,
        creator_member: host,
        member_token: token,
      },
      { status: 201 },
    );
  }),

  // 2. Tham gia phòng bằng mã
  http.post('*/api/v1/rooms/join', async ({ request }) => {
    const body = (await request.json()) as JoinRoomRequest;
    const normalizedCode = body.room_code.trim().toUpperCase();
    const isDemoAlias = normalizedCode === mockRoom.code.toUpperCase() || normalizedCode === 'DIDAU8';
    if (normalizedCode !== currentRoom.code.toUpperCase() && !isDemoAlias) {
      return HttpResponse.json(
        {
          error: {
            code: 'ROOM_NOT_FOUND',
            message: 'Không tìm thấy phòng với mã yêu cầu.',
          },
        },
        { status: 404 },
      );
    }

    // Nếu trước đó đã tạo phòng mới mà nay nhập mã phòng mẫu TRIP08/DIDAU8 thì khôi phục phòng mẫu
    if (isDemoAlias && currentRoom.code.toUpperCase() !== mockRoom.code.toUpperCase()) {
      resetMockDb();
    }

    // Nếu nhập đúng tên chủ phòng mẫu (HoangNam) vào phòng mẫu thì cấp quyền HOST mẫu để tiện test
    if (
      isDemoAlias &&
      body.nickname.trim().toLowerCase() === mockHostMember.nickname.toLowerCase()
    ) {
      const host = membersList.find((m) => m.role === 'HOST') ?? mockHostMember;
      return HttpResponse.json(
        {
          room: currentRoom,
          member: toSelfMember(host),
          member_token: MOCK_HOST_TOKEN,
        },
        { status: 200, headers: versionHeaders() },
      );
    }

    const memberId = crypto.randomUUID();
    const token = crypto.randomUUID();
    const newMember: Member = {
      id: memberId,
      room_id: currentRoom.id,
      nickname: body.nickname,
      avatar_url: body.avatar_url ?? null,
      role: 'MEMBER',
      is_active: true,
      has_origin: false,
      joined_at: new Date().toISOString(),
    };

    membersList.push(newMember);
    tokenToMemberId.set(token, newMember.id);
    bumpStateVersion();

    return HttpResponse.json(
      {
        room: currentRoom,
        member: toSelfMember(newMember),
        member_token: token,
      },
      { status: 200, headers: versionHeaders() },
    );
  }),

  // 3. Lấy thông tin phòng
  http.get('*/api/v1/rooms/:roomId', ({ params }) => {
    const { roomId } = params;
    if (roomId !== currentRoom.id && roomId !== mockRoom.id) {
      return HttpResponse.json(
        {
          error: {
            code: 'ROOM_NOT_FOUND',
            message: 'Phòng không tồn tại.',
            details: { room_id: roomId },
          },
        },
        { status: 404 },
      );
    }

    // CR-11: người xem chỉ thấy `has_origin` của các thành viên, không có toạ độ
    return HttpResponse.json(
      {
        ...currentRoom,
        members: membersList.map((m) => ({ ...m, has_origin: memberOrigins.has(m.id) })),
        total_places: placesList.length,
      },
      { headers: versionHeaders() },
    );
  }),

  // 3b. Cập nhật cấu hình phòng (CR-03, Host only)
  http.patch('*/api/v1/rooms/:roomId', async ({ request }) => {
    const token = request.headers.get('X-Member-Token');
    if (!isHostToken(token)) {
      return HttpResponse.json(
        { error: { code: 'FORBIDDEN_HOST_ONLY', message: 'Thao tác này chỉ dành riêng cho Chủ phòng (HOST).' } },
        { status: 403 },
      );
    }
    const body = (await request.json()) as Record<string, unknown>;
    // CR-14: 1–10 hoặc null (bỏ giới hạn)
    const limit = body.max_places_per_member;
    if (limit !== undefined && limit !== null && (typeof limit !== 'number' || limit < 1 || limit > 10)) {
      return HttpResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Dữ liệu đầu vào không hợp lệ.',
            details: { field: 'max_places_per_member' },
          },
        },
        { status: 422 },
      );
    }
    currentRoom = { ...currentRoom, ...body, updated_at: new Date().toISOString() } as Room;
    bumpStateVersion();
    return HttpResponse.json(currentRoom, { headers: versionHeaders() });
  }),

  // 4. Lấy thông tin thành viên hiện tại
  http.get('*/api/v1/members/me', ({ request }) => {
    const token = request.headers.get('X-Member-Token');
    if (!token) {
      return HttpResponse.json(
        {
          error: {
            code: 'UNAUTHORIZED',
            message: 'Thiếu header xác thực X-Member-Token.',
          },
        },
        { status: 401 },
      );
    }

    return HttpResponse.json(toSelfMember(memberForToken(token)), { headers: versionHeaders() });
  }),

  // 4b. Đặt/xoá vị trí xuất phát riêng của mình (CR-11)
  http.patch('*/api/v1/rooms/:roomId/members/me', async ({ request }) => {
    const token = request.headers.get('X-Member-Token');
    if (!token) {
      return HttpResponse.json(
        { error: { code: 'UNAUTHORIZED', message: 'Thiếu header xác thực X-Member-Token.' } },
        { status: 401 },
      );
    }
    const body = (await request.json()) as Partial<UpdateMyOriginRequest>;
    const { origin_lat: lat, origin_lng: lng } = body;
    const bothMissing = lat === undefined || lng === undefined;
    const half = (lat === null) !== (lng === null);
    const outOfRange =
      (typeof lat === 'number' && (lat < -90 || lat > 90)) ||
      (typeof lng === 'number' && (lng < -180 || lng > 180));
    if (bothMissing || half || outOfRange) {
      return HttpResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Dữ liệu đầu vào không hợp lệ.',
            details: { fields: ['origin_lat', 'origin_lng'] },
          },
        },
        { status: 422 },
      );
    }
    const member = memberForToken(token);
    if (lat === null || lng === null) {
      memberOrigins.delete(member.id);
    } else {
      memberOrigins.set(member.id, { lat, lng });
    }
    if (body.origin_visibility) {
      memberVisibility.set(member.id, body.origin_visibility);
    }
    const nextVis: OriginVisibility = memberVisibility.get(member.id) ?? 'HIDDEN';
    const nextOrigin = memberOrigins.get(member.id);
    const pub = mockPublicOrigin(member.id, nextOrigin, nextVis);
    membersList = membersList.map((m) =>
      m.id === member.id
        ? { ...m, has_origin: memberOrigins.has(member.id), origin_visibility: nextVis, ...pub }
        : m,
    );
    bumpStateVersion();
    const updated = membersList.find((m) => m.id === member.id) ?? member;
    return HttpResponse.json(toSelfMember(updated), { headers: versionHeaders() });
  }),

  // 5. Lấy danh sách địa điểm (sắp xếp theo điểm vote)
  http.get('*/api/v1/rooms/:roomId/places', () => {
    const list = [...placesList].sort(
      (a, b) =>
        placeScore(b) - placeScore(a) ||
        (b.upvotes ?? 0) - (a.upvotes ?? 0) ||
        a.created_at.localeCompare(b.created_at),
    );
    return HttpResponse.json(list);
  }),

  // 39. Tìm toạ độ theo địa chỉ (T4.2) — giả Nominatim: 2 ứng viên quanh Q.1, "khongco" = không thấy
  http.get('*/api/v1/rooms/:roomId/locate/search', ({ request }) => {
    const q = new URL(request.url).searchParams.get('q') ?? '';
    if (q.length < 3) {
      return HttpResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: 'q quá ngắn', details: {} } },
        { status: 422 },
      );
    }
    if (/khongco/i.test(q)) return HttpResponse.json([]);
    return HttpResponse.json([
      { name: q, address: `${q}, Phường Bến Nghé, Quận 1, Thành phố Hồ Chí Minh, 700000, Việt Nam`, latitude: 10.7769, longitude: 106.7009 },
      { name: q, address: `${q}, Phường 6, Quận 3, Thành phố Hồ Chí Minh, Việt Nam`, latitude: 10.7797, longitude: 106.6880 },
    ]);
  }),

  // 40. Đọc toạ độ từ link bản đồ (T4.2) — giả: !3d!4d / @lat,lng; link rút gọn Google → điểm cố định
  http.post('*/api/v1/rooms/:roomId/locate/link', async ({ request }) => {
    const { url } = (await request.json()) as { url: string };
    const decoded = decodeURIComponent(url);
    const name = /\/maps\/place\/([^/@]+)/.exec(decoded)?.[1]?.replace(/\+/g, ' ') ?? null;
    const pin = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(decoded) ?? /@(-?\d+\.\d+),(-?\d+\.\d+)/.exec(decoded);
    if (pin) return HttpResponse.json({ latitude: Number(pin[1]), longitude: Number(pin[2]), name });
    if (/maps\.app\.goo\.gl/.test(url)) {
      return HttpResponse.json({ latitude: 10.7721, longitude: 106.6983, name: 'Quán từ link rút gọn' });
    }
    return HttpResponse.json({ latitude: null, longitude: null, name });
  }),

  // 6. Thêm địa điểm mới
  http.post('*/api/v1/rooms/:roomId/places', async ({ params, request }) => {
    const { roomId } = params;
    const body = (await request.json()) as CreatePlaceRequest;
    const detectedCategory =
      body.category && body.category !== 'OTHER'
        ? body.category
        : detectMockCategory(body.name);

    // Chống trùng external_id (CR-03)
    if (body.external_id) {
      const existing = placesList.find(
        (p) => p.room_id === String(roomId) && p.external_id === body.external_id,
      );
      if (existing) {
        return HttpResponse.json(
          {
            error: {
              code: 'PLACE_ALREADY_ADDED',
              message: 'Địa điểm này đã được thêm vào chuyến đi.',
              details: { place_id: existing.id },
            },
          },
          { status: 409 },
        );
      }
    }

    const token = request.headers.get('X-Member-Token');
    const author = token ? memberForToken(token) : mockHostMember;

    // CR-14: giới hạn số quán mỗi người đề xuất (quán đã xoá không còn trong danh sách nên không tính)
    const limit = currentRoom.max_places_per_member;
    if (limit != null) {
      const used = placesList.filter((p) => p.submitted_by_id === author.id).length;
      if (used >= limit) {
        return HttpResponse.json(
          {
            error: {
              code: 'PLACE_LIMIT_REACHED',
              message: 'Bạn đã đề xuất đủ số quán cho phòng này.',
              details: { limit, used },
            },
          },
          { status: 409 },
        );
      }
    }

    const newPlace: Place = {
      id: crypto.randomUUID(),
      room_id: String(roomId),
      submitted_by_id: author.id,
      submitted_by_nickname: author.nickname,
      name: body.name,
      address: body.address ?? null,
      latitude: body.latitude ?? null,
      longitude: body.longitude ?? null,
      category: detectedCategory,
      status: 'PROPOSED',
      source: body.source ?? (body.external_id ? 'OSM' : undefined),
      external_id: body.external_id ?? null,
      google_place_id: body.google_place_id ?? null,
      cuisine: body.cuisine ?? null,
      brand_key: body.brand_key ?? null,
      opening_hours_raw: body.opening_hours_raw ?? null,
      coords_source: body.coords_source ?? null,
      url: body.url ?? null,
      notes: body.notes ?? null,
      estimated_cost: body.estimated_cost ?? 0,
      open_minute: body.open_minute ?? null,
      close_minute: body.close_minute ?? null,
      upvotes: 0,
      downvotes: 0,
      score: 0,
      current_user_vote: 0,
      created_at: new Date().toISOString(),
    };

    placesList.unshift(newPlace);
    bumpStateVersion();
    return HttpResponse.json(newPlace, { status: 201, headers: versionHeaders() });
  }),

  // 7. Cập nhật trạng thái / thông tin địa điểm
  http.patch(
    '*/api/v1/rooms/:roomId/places/:placeId',
    async ({ params, request }) => {
      const { placeId } = params;
      const body = (await request.json()) as Partial<Place>;
      const index = placesList.findIndex((p) => p.id === placeId);
      if (index === -1) {
        return HttpResponse.json(
          {
            error: {
              code: 'PLACE_NOT_FOUND',
              message: 'Không tìm thấy địa điểm.',
            },
          },
          { status: 404 },
        );
      }

      placesList[index] = { ...placesList[index], ...body };
      return HttpResponse.json(placesList[index]);
    },
  ),

  // 8. Xóa địa điểm
  http.delete('*/api/v1/rooms/:roomId/places/:placeId', ({ params }) => {
    const { placeId } = params;
    placesList = placesList.filter((p) => p.id !== placeId);
    bumpStateVersion();
    return HttpResponse.json({ success: true, deleted_id: placeId }, { headers: versionHeaders() });
  }),

  // 9. Bỏ phiếu cho địa điểm
  http.post(
    '*/api/v1/rooms/:roomId/places/:placeId/votes',
    async ({ params, request }) => {
      const { placeId } = params;
      const body = (await request.json()) as VoteRequest;
      const place = placesList.find((p) => p.id === placeId);

      if (!place) {
        return HttpResponse.json(
          {
            error: {
              code: 'PLACE_NOT_FOUND',
              message: 'Địa điểm không tồn tại.',
            },
          },
          { status: 404 },
        );
      }

      // Giả lập thay đổi vote
      const prevVote = place.current_user_vote;
      const newVote = body.vote_value;

      let upvotes = place.upvotes;
      let downvotes = place.downvotes;

      if (prevVote === 1) upvotes--;
      if (prevVote === -1) downvotes--;

      if (newVote === 1) upvotes++;
      if (newVote === -1) downvotes++;

      place.upvotes = upvotes;
      place.downvotes = downvotes;
      place.score = upvotes - downvotes;
      place.current_user_vote = newVote;

      return HttpResponse.json({
        place_id: place.id,
        upvotes: place.upvotes,
        downvotes: place.downvotes,
        score: place.score,
        current_user_vote: place.current_user_vote,
      });
    },
  ),

  // 10. Hủy bỏ phiếu
  http.delete(
    '*/api/v1/rooms/:roomId/places/:placeId/votes',
    ({ params }) => {
      const { placeId } = params;
      const place = placesList.find((p) => p.id === placeId);

      if (!place) {
        return HttpResponse.json(
          {
            error: {
              code: 'PLACE_NOT_FOUND',
              message: 'Địa điểm không tồn tại.',
            },
          },
          { status: 404 },
        );
      }

      if (place.current_user_vote === 1) place.upvotes--;
      if (place.current_user_vote === -1) place.downvotes--;
      place.current_user_vote = 0;
      place.score = place.upvotes - place.downvotes;

      return HttpResponse.json({
        place_id: place.id,
        upvotes: place.upvotes,
        downvotes: place.downvotes,
        score: place.score,
        current_user_vote: 0,
      });
    },
  ),

  // 11. Gợi ý chuỗi quán đa chặng OMP + Layered DP (T1.4)
  http.post('*/api/v1/rooms/:roomId/omp/recommend', async ({ request }) => {
    if (!request.headers.get('X-Member-Token')) return unauthorized();
    const body = (await request.json()) as OmpRecommendRequest;
    return HttpResponse.json(mockRecommendOmp(body), { headers: versionHeaders() });
  }),

  // 11b. Tâm nhóm (ALGO-01, CR-11): chỉ tính người đã chia sẻ vị trí, làm tròn 3 chữ số, không lộ toạ độ ai
  http.get('*/api/v1/rooms/:roomId/group-center', ({ request }) => {
    if (!request.headers.get('X-Member-Token')) return unauthorized();
    const points = [...memberOrigins.values()];
    if (points.length < 2) {
      return HttpResponse.json(
        { available: false, center: null, area_label: null, member_count: points.length, nearby_pois: [] },
        { headers: versionHeaders() },
      );
    }
    const center = mockGroupCenter(points);
    const nearby = mockPois
      .map((poi) => ({ ...poi, distance_km: Math.round(mockKm(center, poi) * 1000) / 1000 }))
      .filter((poi) => poi.distance_km <= 2)
      .sort((a, b) => a.distance_km - b.distance_km)
      .slice(0, 10);
    return HttpResponse.json(
      { available: true, center, area_label: 'Q1', member_count: points.length, nearby_pois: nearby },
      { headers: versionHeaders() },
    );
  }),

  // 11d. Tổng khả thi của lịch (ALGO-03, CR-12 phần 2)
  http.get('*/api/v1/rooms/:roomId/schedule/feasibility', ({ request }) => {
    if (!request.headers.get('X-Member-Token')) return unauthorized();
    return HttpResponse.json(mockFeasibility(), { headers: versionHeaders() });
  }),

  // 11e. Đường của tôi tới một quán (CR-15 mục 37): CHỈ của người gọi, không toạ độ, không khoá cache
  http.get('*/api/v1/rooms/:roomId/routes/me', ({ request }) => {
    const token = request.headers.get('X-Member-Token');
    if (!token) return unauthorized();
    const placeId = new URL(request.url).searchParams.get('place_id');
    const place = placesList.find((p) => p.id === placeId);
    if (!place) {
      return HttpResponse.json({ error: { code: 'PLACE_NOT_FOUND', message: 'Không tìm thấy quán.' } }, { status: 404 });
    }
    const origin = memberOrigins.get(memberForToken(token).id);
    if (!origin) {
      return HttpResponse.json({ error: { code: 'NO_ORIGIN', message: 'Bạn chưa chia sẻ vị trí.' } }, { status: 404 });
    }
    const c = coordOfPlace(place);
    if (!c) {
      return HttpResponse.json({ error: { code: 'NO_PLACE_COORDS', message: 'Quán chưa có toạ độ.' } }, { status: 404 });
    }
    const body: MyRoutes = { place_id: place.id, to_place: mockRouteLeg(origin, c, true), to_home: mockRouteLeg(c, origin, true) };
    return HttpResponse.json(body, { headers: versionHeaders() });
  }),

  // 11e'. Vòng đường của tôi qua 1–8 quán (mục 41): nhà → q1 → … → qK → nhà; quán lặp liền nhau gộp một; không toạ độ
  http.get('*/api/v1/rooms/:roomId/routes/me/chain', ({ request }) => {
    const token = request.headers.get('X-Member-Token');
    if (!token) return unauthorized();
    const asked = new URL(request.url).searchParams.getAll('place_id');
    if (asked.length < 1 || asked.length > 8) {
      return HttpResponse.json({ error: { code: 'VALIDATION_ERROR', message: 'Cần 1–8 quán.' } }, { status: 422 });
    }
    const ids = asked.filter((id, i) => i === 0 || id !== asked[i - 1]);
    const coords: LatLngPoint[] = [];
    for (const id of ids) {
      const place = placesList.find((p) => p.id === id);
      if (!place) {
        return HttpResponse.json({ error: { code: 'PLACE_NOT_FOUND', message: 'Không tìm thấy quán.' } }, { status: 404 });
      }
      const c = coordOfPlace(place);
      if (!c) {
        return HttpResponse.json({ error: { code: 'NO_PLACE_COORDS', message: 'Quán chưa có toạ độ.' } }, { status: 404 });
      }
      coords.push(c);
    }
    const origin = memberOrigins.get(memberForToken(token).id);
    if (!origin) {
      return HttpResponse.json({ error: { code: 'NO_ORIGIN', message: 'Bạn chưa chia sẻ vị trí.' } }, { status: 404 });
    }
    const body: ChainRoutes = {
      place_ids: ids,
      to_first: mockRouteLeg(origin, coords[0], true),
      legs: coords.slice(1).map((c, i) => ({
        from_place_id: ids[i],
        to_place_id: ids[i + 1],
        ...mockRouteLeg(coords[i], c, false),
      })),
      from_last: mockRouteLeg(coords[coords.length - 1], origin, true),
    };
    return HttpResponse.json(body, { headers: versionHeaders() });
  }),

  // 11f. Đường giữa các mục lịch (CR-15 mục 38): cặp liên tiếp của ngày phòng, như mục 36
  http.get('*/api/v1/rooms/:roomId/schedule/routes', ({ request }) => {
    if (!request.headers.get('X-Member-Token')) return unauthorized();
    const items = scheduleList
      .filter((x) => (x.day_offset ?? 0) === 0)
      .sort((x, y) => x.start_minute - y.start_minute || x.order_index - y.order_index);
    const legs: ScheduleRoutes['legs'] = [];
    let unknown = 0;
    for (let i = 0; i + 1 < items.length; i++) {
      const pa = placesList.find((p) => p.id === items[i].place_id);
      const pb = placesList.find((p) => p.id === items[i + 1].place_id);
      const a = pa ? coordOfPlace(pa) : null;
      const b = pb ? coordOfPlace(pb) : null;
      if (!a || !b) {
        unknown++;
        continue;
      }
      const km = mockKmEst(a, b);
      legs.push({
        from_item_id: items[i].id,
        to_item_id: items[i + 1].id,
        km: round3(km),
        minutes: mockMin(km),
        shape: mockShape(a, b, false),
        source: 'VALHALLA',
      });
    }
    const body: ScheduleRoutes = { legs, unknown_leg_count: unknown };
    return HttpResponse.json(body, { headers: versionHeaders() });
  }),

  // 12. Lấy danh sách lịch trình
  http.get('*/api/v1/rooms/:roomId/schedule', () => {
    return HttpResponse.json(scheduleList);
  }),

  // 13. Thêm mục vào lịch trình
  http.post('*/api/v1/rooms/:roomId/schedule', async ({ params, request }) => {
    const { roomId } = params;
    const body = (await request.json()) as CreateScheduleItemRequest;
    const place = placesList.find((p) => p.id === body.place_id);

    const newItem: ScheduleItem = {
      id: crypto.randomUUID(),
      room_id: String(roomId),
      place_id: body.place_id,
      place_name: place?.name ?? 'Địa điểm',
      place_address: place?.address ?? null,
      day_offset: body.day_offset,
      start_minute: body.start_minute,
      end_minute: body.end_minute,
      order_index: scheduleList.length,
      note: body.note ?? null,
    };

    scheduleList.push(newItem);
    return HttpResponse.json(newItem, { status: 201 });
  }),

  // 14. Bulk update lịch trình
  http.put('*/api/v1/rooms/:roomId/schedule', async ({ request }) => {
    const body = (await request.json()) as BulkUpdateScheduleRequest;
    const itemMap = new Map(body.items.map((i) => [i.id, i]));

    scheduleList = scheduleList.map((item) => {
      const update = itemMap.get(item.id);
      if (update) {
        return {
          ...item,
          day_offset: update.day_offset,
          start_minute: update.start_minute,
          end_minute: update.end_minute,
          order_index: update.order_index,
          // Giống backend (CR-10): thiếu `note` trong payload = đặt NULL
          note: update.note ?? null,
        };
      }
      return item;
    });

    scheduleList.sort((a, b) => a.order_index - b.order_index);
    return HttpResponse.json(scheduleList);
  }),

  // 15. Xóa mục lịch trình
  http.delete('*/api/v1/rooms/:roomId/schedule/:itemId', ({ params }) => {
    const { itemId } = params;
    scheduleList = scheduleList.filter((s) => s.id !== itemId);
    return HttpResponse.json({ success: true, deleted_item_id: itemId });
  }),

  // 16. Lấy danh sách xung đột
  http.get('*/api/v1/rooms/:roomId/conflicts', () => {
    return HttpResponse.json(conflictsList);
  }),

  // 17. Đánh giá xung đột
  http.post('*/api/v1/rooms/:roomId/conflicts/evaluate', () => {
    return HttpResponse.json(conflictsList);
  }),

  // 18. Danh sách POI theo Bounding Box
  http.get('*/api/v1/pois', ({ request }) => {
    const url = new URL(request.url);
    const bboxStr = url.searchParams.get('bbox');
    const category = url.searchParams.get('category') as PlaceCategory | null;
    const limit = parseInt(url.searchParams.get('limit') || '500', 10);

    let results = [...mockPois];
    if (category) {
      results = results.filter((p) => p.category === category);
    }

    if (bboxStr) {
      const parts = bboxStr.split(',').map((v) => parseFloat(v.trim()));
      if (parts.length === 4 && !parts.some(isNaN)) {
        let minLat: number, minLng: number, maxLat: number, maxLng: number;
        if (parts[0] > 50) {
          // minLng,minLat,maxLng,maxLat
          [minLng, minLat, maxLng, maxLat] = parts;
        } else {
          // minLat,minLng,maxLat,maxLng
          [minLat, minLng, maxLat, maxLng] = parts;
        }
        results = results.filter(
          (p) => p.lat >= minLat && p.lat <= maxLat && p.lng >= minLng && p.lng <= maxLng
        );
      }
    }

    // CR-17 A: bbox xếp score giảm dần để `limit` giữ quán nổi bật
    results.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    return HttpResponse.json(results.slice(0, limit));
  }),

  // 19. Tìm kiếm POI không dấu
  http.get('*/api/v1/pois/search', ({ request }) => {
    const url = new URL(request.url);
    const q = url.searchParams.get('q') || '';
    const lat = url.searchParams.get('lat') ? parseFloat(url.searchParams.get('lat')!) : null;
    const lng = url.searchParams.get('lng') ? parseFloat(url.searchParams.get('lng')!) : null;
    const limit = parseInt(url.searchParams.get('limit') || '10', 10);

    const normQ = removeVietnameseTones(q);
    // CR-18: `city` chỉ giữ quán trong thành phố đó (mock chia theo vĩ độ: Hà Nội ở phía bắc 16°)
    const city = url.searchParams.get('city');
    const inCity = (p: Poi) => !city || (city === 'HN' ? p.lat > 16 : p.lat <= 16);
    let matched = mockPois.filter(inCity).filter((p) => {
      const normName = removeVietnameseTones(p.name);
      const normAddress = removeVietnameseTones(p.address || '');
      const normCuisine = removeVietnameseTones(p.cuisine || '');
      const normBrand = removeVietnameseTones(p.brand || '');
      return [normName, normAddress, normCuisine, normBrand].some((text) => text.includes(normQ));
    });

    // Cùng luật backend (MAP-POI §5): khớp tên → dải 3 km → score → khoảng cách
    const tier = (p: Poi) => (removeVietnameseTones(p.name).includes(normQ) ? 0 : 1);
    if (lat !== null && lng !== null) {
      matched = matched.map((p) => ({
        ...p,
        distance_km: Math.round(haversineKm(lat, lng, p.lat, p.lng) * 1000) / 1000,
      }));
    }
    matched.sort(
      (a, b) =>
        tier(a) - tier(b) ||
        Math.floor((a.distance_km ?? 0) / 3) - Math.floor((b.distance_km ?? 0) / 3) ||
        (b.score ?? 0) - (a.score ?? 0) ||
        (a.distance_km ?? 0) - (b.distance_km ?? 0),
    );

    return HttpResponse.json(matched.slice(0, limit));
  }),

  // 19b. Chuỗi cửa hàng khớp truy vấn (CR-17 B) — phải đứng trước `/pois/:prefix/:id`
  http.get('*/api/v1/pois/brands', ({ request }) => {
    const url = new URL(request.url);
    const normQ = removeVietnameseTones(url.searchParams.get('q') || '');
    const lat = url.searchParams.get('lat') ? parseFloat(url.searchParams.get('lat')!) : null;
    const lng = url.searchParams.get('lng') ? parseFloat(url.searchParams.get('lng')!) : null;
    const limit = parseInt(url.searchParams.get('limit') || '5', 10);
    const groups = new Map<string, Poi[]>();
    for (const p of mockPois) {
      if (!p.brand_key || !p.brand || !removeVietnameseTones(p.brand).startsWith(normQ)) continue;
      groups.set(p.brand_key, [...(groups.get(p.brand_key) ?? []), p]);
    }
    const brands = [...groups.entries()]
      .filter(([, pois]) => pois.length >= 3)
      .map(([brand_key, pois]) => ({
        brand_key,
        name: pois[0].brand!,
        count: pois.length,
        nearest_km:
          lat !== null && lng !== null
            ? Math.round(Math.min(...pois.map((p) => haversineKm(lat, lng, p.lat, p.lng))) * 1000) / 1000
            : null,
      }))
      .sort((a, b) => b.count - a.count);
    return HttpResponse.json(brands.slice(0, limit));
  }),

  http.get('*/api/v1/pois/brands/:brandKey', ({ request, params }) => {
    const url = new URL(request.url);
    const lat = url.searchParams.get('lat') ? parseFloat(url.searchParams.get('lat')!) : null;
    const lng = url.searchParams.get('lng') ? parseFloat(url.searchParams.get('lng')!) : null;
    let pois = mockPois.filter((p) => p.brand_key === params.brandKey);
    if (lat !== null && lng !== null) {
      pois = pois
        .map((p) => ({ ...p, distance_km: Math.round(haversineKm(lat, lng, p.lat, p.lng) * 1000) / 1000 }))
        .sort((a, b) => a.distance_km - b.distance_km);
    }
    return HttpResponse.json(pois);
  }),

  // 20. Chi tiết một POI
  http.get('*/api/v1/pois/:prefix/:id', ({ params }) => {
    const extId = `${params.prefix}/${params.id}`;
    const poi = mockPois.find((p) => p.external_id === extId);
    if (!poi) {
      return HttpResponse.json(
        { error: { code: 'NOT_FOUND', message: 'Không tìm thấy địa điểm' } },
        { status: 404 },
      );
    }
    return HttpResponse.json(poi);
  }),

  http.get('*/api/v1/pois/:externalId', ({ params }) => {
    const rawId = params.externalId as string;
    const extId = decodeURIComponent(rawId);
    const poi = mockPois.find((p) => p.external_id === extId || p.external_id === rawId);
    if (!poi) {
      return HttpResponse.json(
        { error: { code: 'NOT_FOUND', message: 'Không tìm thấy địa điểm' } },
        { status: 404 },
      );
    }
    return HttpResponse.json(poi);
  }),

  // 21. Khớp Google Place ID
  http.post('*/api/v1/pois/google-match', async ({ request }) => {
    const body = (await request.json()) as GoogleMatchRequest;
    let placeId = googleLinks.get(body.external_id);
    if (placeId === undefined) {
      placeId = `ChIJ_mock_${body.external_id.replace(/[^a-zA-Z0-9]/g, '_')}`;
      googleLinks.set(body.external_id, placeId);
    }
    return HttpResponse.json({
      google_place_id: placeId,
      reason: 'OK',
    });
  }),

  // 22. Báo sai khớp Google Place ID
  http.delete('*/api/v1/pois/google-match/:prefix/:id', ({ params }) => {
    const extId = `${params.prefix}/${params.id}`;
    googleLinks.delete(extId);
    return HttpResponse.json({ success: true, message: 'Đã hủy liên kết Google Place ID' });
  }),

  http.delete('*/api/v1/pois/google-match/:externalId', ({ params }) => {
    const rawId = params.externalId as string;
    const extId = decodeURIComponent(rawId);
    googleLinks.delete(extId);
    googleLinks.delete(rawId);
    return HttpResponse.json({ success: true, message: 'Đã hủy liên kết Google Place ID' });
  }),


  // 23. Lấy đánh giá nội bộ
  http.get('*/api/v1/reviews', ({ request }) => {
    const url = new URL(request.url);
    const externalKey = url.searchParams.get('external_key') || '';
    const items = reviewsList.filter((r) => r.external_key === externalKey);
    const count = items.length;
    const avg =
      count > 0 ? Number((items.reduce((acc, r) => acc + r.rating, 0) / count).toFixed(1)) : 0;

    const tagCounts: Record<string, number> = {};
    items.forEach((r) => {
      r.tags.forEach((t) => {
        tagCounts[t] = (tagCounts[t] || 0) + 1;
      });
    });
    const tags_top3 = Object.entries(tagCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([t]) => t);

    return HttpResponse.json({
      avg,
      count,
      tags_top3,
      items,
    });
  }),

  // 24. Đăng / cập nhật đánh giá nội bộ
  http.put('*/api/v1/reviews', async ({ request }) => {
    const body = (await request.json()) as CreateReviewRequest;
    const token = request.headers.get('X-Member-Token');
    const member = token ? memberForToken(token) : mockHostMember;

    const existingIndex = reviewsList.findIndex(
      (r) => r.external_key === body.external_key && r.member_id === member.id,
    );

    const updatedReview: PlaceReview = {
      id: existingIndex >= 0 ? reviewsList[existingIndex].id : crypto.randomUUID(),
      external_key: body.external_key,
      room_id: currentRoom.id,
      member_id: member.id,
      nickname: member.nickname,
      rating: body.rating,
      comment: body.comment ?? null,
      tags: body.tags ?? [],
      created_at:
        existingIndex >= 0 ? reviewsList[existingIndex].created_at : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    if (existingIndex >= 0) {
      reviewsList[existingIndex] = updatedReview;
    } else {
      reviewsList.push(updatedReview);
    }

    return HttpResponse.json(updatedReview);
  }),

  // 30. Xem trước lịch trình tự động (Auto-plan Preview)
  http.post('*/api/v1/rooms/:roomId/schedule/auto-plan', async ({ request, params }) => {
    const { roomId } = params;
    const body = ((await request.json().catch(() => ({}))) || {}) as AutoPlanPreviewRequest;
    const dayOffset = body.day_offset ?? 0;
    const durationOverrides = body.duration_overrides || {};

    const roomPlaces = placesList.filter((p) => p.room_id === roomId);
    let candidates = roomPlaces.filter((p) => p.status === 'ACCEPTED');
    let usedFallback = false;
    if (candidates.length === 0) {
      candidates = [...roomPlaces].sort((a, b) => b.score - a.score);
      usedFallback = true;
    }

    let currentMinute = 1020; // 17:00
    const slots = candidates.slice(0, 3).map((p, i) => {
      const duration = durationOverrides[p.id] || (p.category === 'FOOD' ? 75 : 60);
      const start = currentMinute;
      const end = start + duration;
      currentMinute = end + 15;
      return {
        place_id: p.id,
        day_offset: dayOffset,
        start_minute: start,
        end_minute: end,
        travel_from_prev_min: i === 0 ? 0 : 15,
        reasons: [
          p.category === 'FOOD'
            ? 'Ăn tối trong khung 17:30–20:30'
            : 'Điểm tiếp theo theo tuyến đường',
          'Cách điểm trước ~15 phút di chuyển',
        ],
        reason_codes: [
          p.category === 'FOOD'
            ? { code: 'MEAL_WINDOW', params: { window: 'dinner', start_minute: 1050, end_minute: 1230 } }
            : { code: 'DRINK', params: {} },
          i === 0
            ? { code: 'TRAVEL_FROM', params: { travel_min: 15, from_origin: true } }
            : { code: 'TRAVEL_FROM', params: { travel_min: 15, from_name: candidates[i - 1].name } },
        ],
      };
    });

    const dropped = candidates.slice(3).map((p) => ({
      place_id: p.id,
      reason: 'Hết khung thời gian trong buổi (23:00)',
      reason_code: 'OUT_OF_TIME',
      reason_params: {},
    }));

    const planHash = `hash_${slots.map((s) => `${s.place_id}:${s.start_minute}:${s.end_minute}`).join('_')}`;

    return HttpResponse.json({
      slots,
      dropped,
      total_travel_min: slots.length > 1 ? (slots.length - 1) * 15 : 0,
      total_cost: candidates.slice(0, 3).reduce((sum, p) => sum + p.estimated_cost, 0),
      used_fallback: usedFallback,
      plan_hash: planHash,
    });
  }),

  // 31. Áp dụng lịch trình tự động (Auto-plan Apply)
  http.post('*/api/v1/rooms/:roomId/schedule/auto-plan/apply', async ({ request, params }) => {
    const { roomId } = params;
    const body = (await request.json()) as AutoPlanApplyRequest;

    if (!body.plan_hash || body.plan_hash.startsWith('INVALID')) {
      return HttpResponse.json(
        {
          error: {
            code: 'STALE_PLAN',
            message: 'Dữ liệu phòng đã thay đổi, vui lòng xem trước lại',
          },
        },
        { status: 409 },
      );
    }

    scheduleList = scheduleList.filter((s) => s.room_id !== roomId);
    body.slots.forEach((slot, index) => {
      const place = placesList.find((p) => p.id === slot.place_id);
      scheduleList.push({
        id: crypto.randomUUID(),
        room_id: roomId as string,
        place_id: slot.place_id,
        place_name: place?.name ?? 'Địa điểm',
        place_address: place?.address ?? null,
        day_offset: slot.day_offset,
        start_minute: slot.start_minute,
        end_minute: slot.end_minute,
        order_index: index,
        note: slot.reasons.join(', '),
      });
    });

    return HttpResponse.json(scheduleList.filter((s) => s.room_id === roomId));
  }),

  // 32. T2.1 Focus Discussion: GET lịch sử toàn phòng (1 request)
  http.get('*/api/v1/rooms/:roomId/messages', ({ params }) => {
    const roomId = String(params.roomId);
    const notesByVenue: Record<
      string,
      { venueId: string; content: string; updatedBy: string | null; updatedAt: string | null }
    > = {};
    for (const p of placesList.filter((pl) => pl.room_id === roomId)) {
      notesByVenue[p.id] = {
        venueId: p.id,
        content: '',
        updatedBy: null,
        updatedAt: null,
      };
    }
    return HttpResponse.json({
      roomId,
      messages: [],
      notesByVenue,
    });
  }),

  // Ảnh chat: upload byte thô → id; GET trả lại đúng ảnh
  http.post('*/api/v1/rooms/:roomId/images', async ({ request }) => {
    const blob = await request.blob();
    const id = crypto.randomUUID();
    chatImages.set(id, blob);
    return HttpResponse.json({ id, mime: blob.type, sizeBytes: blob.size }, { status: 201 });
  }),
  http.get('*/api/v1/images/:imageId', ({ params }) => {
    const blob = chatImages.get(String(params.imageId));
    if (!blob) return new HttpResponse(null, { status: 404 });
    return new HttpResponse(blob, { headers: { 'Content-Type': blob.type || 'image/webp' } });
  }),

  // 33. T2.1 Focus Discussion: PATCH ghi chú chung của quán
  http.patch('*/api/v1/rooms/:roomId/venues/:venueId/note', async ({ request, params }) => {
    const roomId = String(params.roomId);
    const venueId = String(params.venueId);
    const body = (await request.json()) as { content?: string };
    const content = typeof body.content === 'string' ? body.content.trim().slice(0, 400) : '';
    return HttpResponse.json({
      roomId,
      venueId,
      content,
      updatedBy: membersList[0]?.id ?? null,
      updatedAt: new Date().toISOString(),
    });
  }),
];

