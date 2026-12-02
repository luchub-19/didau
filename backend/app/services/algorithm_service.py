"""Algorithm Engine: tâm nhóm (ALGO-01), OMP + Layered DP đa chặng (T1.4), khả thi lịch (ALGO-03)."""

import logging
import math
from dataclasses import dataclass
from datetime import datetime, time
from typing import Any
from uuid import UUID

from app.core import algo_config as cfg
from app.core.exceptions import RoomNotFoundError
from app.core.time_utils import VIETNAM_TZ
from app.domain.algorithms import compute_group_center
from app.domain.algorithms.feasibility import (
    PlanItem,
    assess_leg,
    consecutive_pairs,
    depart_datetime,
    plan_feasibility,
    plan_items_from_dicts,
)
from app.domain.algorithms.group_center import within_radius
from app.domain.algorithms.ordered_median import OmpEval, omp_weights, solve_dp
from app.domain.models.member import Member
from app.domain.models.place import Place
from app.domain.models.room import Room
from app.domain.patterns.conflict_rule.rule import ConflictContext
from app.domain.patterns.itinerary.travel import (
    CachedEstimator,
    Coord,
    DbCachedEstimator,
    Leg,
    TravelSource,
    get_travel_estimator,
)
from app.repositories import (
    IMemberRepository,
    IPlaceRepository,
    IRoomRepository,
    IScheduleRepository,
    IVoteRepository,
)
from app.schemas.algorithm import (
    FeasibilityLeg,
    GroupCenterResponse,
    LatLng,
    OmpMemberTrip,
    OmpParams,
    OmpRecommendRequest,
    OmpRecommendResponse,
    ScheduleFeasibility,
)
from app.schemas.poi import PoiResponse
from app.services.poi_service import PoiService, get_poi_service

logger = logging.getLogger(__name__)

KM_PER_DEG = 111.32


@dataclass(frozen=True, slots=True)
class _OriginMember:
    member_id: UUID
    nickname: str
    origin: Coord


def _extract_member_origins(members: list[Member]) -> tuple[list[_OriginMember], int]:
    """Chỉ lấy thành viên đang hoạt động tự chia sẻ toạ độ; người thiếu vị trí được đếm riêng."""
    active_origins: list[_OriginMember] = []
    excluded = 0
    for m in members:
        if not m.is_active:
            continue
        if m.origin_lat is not None and m.origin_lng is not None:
            active_origins.append(
                _OriginMember(
                    member_id=m.id,
                    nickname=m.nickname,
                    origin=(float(m.origin_lat), float(m.origin_lng)),
                )
            )
        else:
            excluded += 1
    return active_origins, excluded


def shared_origins(members: list[Member]) -> list[tuple[float, float]]:
    """Vị trí của các thành viên hoạt động ĐÃ CHIA SẺ (không gồm điểm hẹn của host — §3)."""
    return [
        (m.origin_lat, m.origin_lng)
        for m in members
        if m.is_active and m.origin_lat is not None and m.origin_lng is not None
    ]


class AlgorithmService:
    def __init__(
        self,
        room_repo: IRoomRepository,
        member_repo: IMemberRepository,
        place_repo: IPlaceRepository,
        vote_repo: IVoteRepository,
        poi_service: PoiService | None = None,
        schedule_repo: IScheduleRepository | None = None,
    ) -> None:
        self.room_repo = room_repo
        self.member_repo = member_repo
        self.place_repo = place_repo
        self.vote_repo = vote_repo
        self._poi_service = poi_service
        self.schedule_repo = schedule_repo

    @property
    def poi_service(self) -> PoiService:
        return self._poi_service or get_poi_service()

    async def _room(self, room_id: UUID) -> Room:
        room = await self.room_repo.get_by_id(room_id)
        if room is None:
            raise RoomNotFoundError(
                message="Không tìm thấy phòng với mã yêu cầu.", details={"room_id": str(room_id)}
            )
        return room

    # ── ALGO-01 ───────────────────────────────────────────────────────────────────────────────
    async def group_center(self, room_id: UUID) -> GroupCenterResponse:
        room = await self._room(room_id)
        members = await self.member_repo.list_by_room(room_id)
        result = compute_group_center(shared_origins(members), room.city)
        if not result.available or result.center is None:
            return GroupCenterResponse(available=False, member_count=result.member_count)
        return GroupCenterResponse(
            available=True,
            center=LatLng(lat=result.center[0], lng=result.center[1]),
            area_label=result.area_label,
            member_count=result.member_count,
            nearby_pois=self._nearby_pois(result.center),
        )

    def _nearby_pois(self, center: tuple[float, float]) -> list[PoiResponse]:
        """POI trong `CENTER_RADIUS_KM` quanh tâm, gần → xa, tối đa `CENTER_MAX_PLACES`."""
        lat, lng = center
        dlat = cfg.CENTER_RADIUS_KM / KM_PER_DEG
        dlng = cfg.CENTER_RADIUS_KM / (KM_PER_DEG * max(0.01, math.cos(math.radians(lat))))
        pois = self.poi_service.in_bbox(
            (lat - dlat, lng - dlng, lat + dlat, lng + dlng), None, limit=10**6
        )
        out: list[PoiResponse] = []
        for dist, poi in within_radius(center, pois)[: cfg.CENTER_MAX_PLACES]:
            item = PoiResponse.model_validate(poi, from_attributes=True)
            out.append(item.model_copy(update={"distance_km": round(dist, 3)}))
        return out

    # ── T1.4: OMP + Layered DP đa chặng thống nhất ─────────────────────────────────────────────
    async def recommend_omp(
        self, room_id: UUID, req: OmpRecommendRequest
    ) -> OmpRecommendResponse:
        """Tính gợi ý chuỗi quán đa chặng bằng OMP + Layered DP với ma trận đường đi thật (Valhalla/cache/Haversine)."""
        room = await self._room(room_id)
        lam, k = cfg.OMP_FAIRNESS_MODES[req.fairness_mode]
        params = OmpParams(lambda_=lam, k=k)

        places = await self.place_repo.list_by_room(room_id)
        votes = await self.vote_repo.get_vote_summary_by_room(room_id)
        place_by_id = {p.id: p for p in places}

        stage_activity_ids: list[str] = []
        stages: list[list[Place]] = []
        has_competing_unlocked_stage = False
        saw_stage_place = False

        for st in req.stages:
            raw_places = [place_by_id[pid] for pid in st.place_ids if pid in place_by_id]
            if raw_places:
                saw_stage_place = True
            with_coords = [
                p for p in raw_places if p.latitude is not None and p.longitude is not None
            ]
            if not with_coords:
                continue

            if st.locked_place_id is not None:
                locked = next((p for p in with_coords if p.id == st.locked_place_id), None)
                if locked is not None:
                    stage_activity_ids.append(st.activity_id)
                    stages.append([locked])
                    continue

            has_votes = any(
                (votes.get(p.id, {}).get("upvotes", 0) + votes.get(p.id, {}).get("downvotes", 0))
                > 0
                for p in with_coords
            )
            candidates = with_coords
            if has_votes:
                scores = {
                    p.id: votes.get(p.id, {}).get("upvotes", 0)
                    - votes.get(p.id, {}).get("downvotes", 0)
                    for p in with_coords
                }
                top_score = max(scores.values())
                candidates = [p for p in with_coords if scores[p.id] == top_score]

            if len(candidates) >= 2:
                has_competing_unlocked_stage = True
            stage_activity_ids.append(st.activity_id)
            stages.append(candidates)

        if not stages:
            reason = "NO_PLACE_COORDS" if saw_stage_place else "NO_COMPETING_STAGE"
            return OmpRecommendResponse(
                available=False,
                reason=reason,
                fairness_mode=req.fairness_mode,
                params=params,
            )

        if not has_competing_unlocked_stage:
            return OmpRecommendResponse(
                available=False,
                reason="NO_COMPETING_STAGE",
                fairness_mode=req.fairness_mode,
                params=params,
            )

        members = await self.member_repo.list_by_room(room_id)
        tie_members, excluded = _extract_member_origins(members)
        origin_count = len(tie_members)
        if origin_count == 0:
            return OmpRecommendResponse(
                available=False,
                reason="NO_ORIGINS",
                origin_count=0,
                excluded_member_count=excluded,
                fairness_mode=req.fairness_mode,
                params=params,
            )

        estimator = get_travel_estimator()
        depart = self._depart_at(room)
        origins: list[Coord] = [m.origin for m in tie_members]

        first_coords: list[Coord] = [
            (float(p.latitude), float(p.longitude)) for p in stages[0]  # type: ignore[arg-type]
        ]
        last_coords: list[Coord] = [
            (float(p.latitude), float(p.longitude)) for p in stages[-1]  # type: ignore[arg-type]
        ]
        go_mat = await estimator.amatrix(origins, first_coords, depart)
        back_mat = await estimator.amatrix(last_coords, origins, depart)

        legs_map: dict[tuple[Any, Any], Leg] = {}
        for i in range(origin_count):
            for j, p in enumerate(stages[0]):
                legs_map[("m", i), ("p", p.id)] = go_mat[i][j]
        for j, p in enumerate(stages[-1]):
            for i in range(origin_count):
                legs_map[("p", p.id), ("m", i)] = back_mat[j][i]

        for t in range(len(stages) - 1):
            src_coords: list[Coord] = [
                (float(p.latitude), float(p.longitude)) for p in stages[t]  # type: ignore[arg-type]
            ]
            dst_coords: list[Coord] = [
                (float(p.latitude), float(p.longitude)) for p in stages[t + 1]  # type: ignore[arg-type]
            ]
            mid_mat = await estimator.amatrix(src_coords, dst_coords, depart)
            for iu, u in enumerate(stages[t]):
                for iv, v in enumerate(stages[t + 1]):
                    legs_map[("p", u.id), ("p", v.id)] = mid_mat[iu][iv]

        member_nodes = [("m", i) for i in range(origin_count)]
        stage_nodes = [[("p", p.id) for p in st] for st in stages]

        def dist_fn(a: Any, b: Any) -> float:
            return legs_map[a, b].distance_km

        def tie_key_fn(node: Any) -> tuple[Any, str]:
            p = place_by_id[node[1]]
            return (p.created_at, str(p.id))

        best = solve_dp(
            member_nodes,
            stage_nodes,
            dist_fn,
            lam=lam,
            k=k,
            tie_key=tie_key_fn,
        )

        def combo_member_minutes(ev: OmpEval) -> list[int]:
            first_node, last_node = ev.combo[0], ev.combo[-1]
            mid_min = sum(
                legs_map[ev.combo[idx], ev.combo[idx + 1]].minutes
                for idx in range(len(ev.combo) - 1)
            )
            return [
                legs_map[("m", i), first_node].minutes
                + mid_min
                + legs_map[last_node, ("m", i)].minutes
                for i in range(origin_count)
            ]

        best_minutes = combo_member_minutes(best)
        max_minutes = max(best_minutes) if best_minutes else 0

        min_sum_max_minutes: int | None = max_minutes
        saved_minutes = 0
        if req.fairness_mode != "minsum" and origin_count >= 2:
            minsum_best = solve_dp(
                member_nodes,
                stage_nodes,
                dist_fn,
                lam=0.0,
                k=1.0,
                tie_key=tie_key_fn,
            )
            minsum_minutes = combo_member_minutes(minsum_best)
            min_sum_max_minutes = max(minsum_minutes) if minsum_minutes else max_minutes
            saved_minutes = max(0, min_sum_max_minutes - max_minutes)

        weights = omp_weights(origin_count, lam)
        cost_order = sorted(
            range(origin_count),
            key=lambda i: (best.costs[i], str(tie_members[i].member_id)),
        )
        rank_by_member = {idx: (r + 1, weights[r]) for r, idx in enumerate(cost_order)}

        member_round_trips = [
            OmpMemberTrip(
                member_id=tie_members[i].member_id,
                nickname=tie_members[i].nickname,
                km=round(best.distances[i], 1),
                minutes=best_minutes[i],
                rank=rank_by_member[i][0],
                weight=round(rank_by_member[i][1], 4),
            )
            for i in range(origin_count)
        ]
        member_round_trips.sort(key=lambda m: (-m.minutes, -m.km, str(m.member_id)))

        total_combinations = math.prod(len(st) for st in stages)
        endpoint_combos = len(stages[0]) * len(stages[-1])
        pruned_combinations = (
            max(0, total_combinations - endpoint_combos) if len(stages) >= 3 else 0
        )

        sources = {leg.source for leg in legs_map.values()}
        if not sources or TravelSource.ESTIMATE in sources:
            source_str = TravelSource.ESTIMATE.value
        elif len(sources) == 1:
            source_str = next(iter(sources)).value
        else:
            source_str = "MIXED"
        estimated = source_str == TravelSource.ESTIMATE.value
        if estimated:
            from app.services.route_service import request_warm

            request_warm(room_id)

        return OmpRecommendResponse(
            available=True,
            reason=None,
            origin_count=origin_count,
            excluded_member_count=excluded,
            fairness_mode=req.fairness_mode,
            params=params,
            stage_activity_ids=stage_activity_ids,
            recommended_place_ids=[node[1] for node in best.combo],
            psi=round(best.psi, 3),
            max_minutes=max_minutes,
            total_km=round(best.total_km, 1),
            min_sum_max_minutes=min_sum_max_minutes,
            saved_minutes_vs_minsum=saved_minutes,
            total_combinations=total_combinations,
            pruned_combinations=pruned_combinations,
            estimated=estimated,
            source=source_str,
            member_round_trips=member_round_trips,
        )

    @staticmethod
    def _depart_at(room: Room) -> datetime:
        return datetime.combine(
            room.event_date, time(room.start_minute // 60, room.start_minute % 60), tzinfo=VIETNAM_TZ
        )

    # ── ALGO-03 ───────────────────────────────────────────────────────────────────────────────
    async def schedule_feasibility(self, room_id: UUID) -> ScheduleFeasibility:
        """Tổng kế hoạch của ngày phòng (`day_offset = 0`, vì khung giờ là của một ngày) — §5.

        Mỗi cặp liên tiếp: chặng khởi hành lúc kết thúc mục trước (Google nếu bật, lỗi → ước lượng).
        """
        if self.schedule_repo is None:
            raise RuntimeError("AlgorithmService cần schedule_repo để tính khả thi lịch.")
        room = await self._room(room_id)
        places = await self.place_repo.list_by_room(room_id)
        schedule = await self.schedule_repo.list_by_room(room_id)
        items = plan_items_from_dicts(
            [
                {
                    "id": s.id,
                    "place_id": s.place_id,
                    "day_offset": s.day_offset,
                    "start_minute": s.start_minute,
                    "end_minute": s.end_minute,
                    "order_index": s.order_index,
                }
                for s in schedule
                if (s.day_offset or 0) == 0
            ],
            _place_coords(places),
        )
        estimator = get_travel_estimator()
        legs = []
        unknown = 0
        for curr, nxt in consecutive_pairs(items):
            if curr.coord is None or nxt.coord is None:
                unknown += 1
                continue
            leg = await estimator.aleg(
                curr.coord, nxt.coord, depart_datetime(room.event_date, 0, curr.end_minute)
            )
            legs.append(assess_leg(curr, nxt, leg, room.event_date))
        result = plan_feasibility(room.start_minute, room.end_minute, items, legs, unknown)
        return ScheduleFeasibility(
            window_min=result.window_min,
            required_total_min=result.required_total_min,
            buffer_total_min=result.buffer_total_min,
            is_feasible=result.is_feasible,
            legs=[
                FeasibilityLeg(
                    from_item_id=lg.from_item.item_id,
                    to_item_id=lg.to_item.item_id,
                    eta_min=lg.eta_min,
                    margin_min=lg.margin_min,
                    buffer_min=lg.buffer_min,
                    gap_min=lg.gap_min,
                    slack_min=lg.slack_min,
                    distance_km=round(lg.distance_km, 3),
                    risk=lg.risk.value,
                    peak=lg.peak,
                    source=lg.source.value,
                )
                for lg in result.legs
            ],
            estimated=result.estimated,
            item_count=result.item_count,
            unknown_leg_count=result.unknown_leg_count,
        )

def _place_coords(places: list[Place]) -> dict[str, tuple[float, float]]:
    return {
        str(p.id): (float(p.latitude), float(p.longitude))
        for p in places
        if p.latitude is not None and p.longitude is not None
    }


async def warm_schedule_legs(context: ConflictContext) -> None:
    """Làm ấm cache Google cho các cặp liên tiếp trước khi `TravelTimeConflictRule` (đồng bộ) chạy, để cảnh báo và
    `GET /schedule/feasibility` cùng số. Valhalla (gđ7): chỉ nạp km đã lưu trong DB vào RAM (không gọi mạng — km
    quán ↔ quán đã được làm ấm nền khi thêm quán). Estimator ước lượng thuần thì không làm gì."""
    estimator = get_travel_estimator()
    if not isinstance(estimator, CachedEstimator | DbCachedEstimator):
        return
    coords = {
        str(p.place_id): (float(p.latitude), float(p.longitude))
        for p in context.places
        if p.latitude is not None and p.longitude is not None
    }
    pairs: list[tuple[PlanItem, PlanItem]] = consecutive_pairs(
        plan_items_from_dicts(context.schedule_items, coords)
    )
    if isinstance(estimator, DbCachedEstimator):
        await estimator.load(
            [(c.coord, n.coord) for c, n in pairs if c.coord is not None and n.coord is not None]
        )
        return
    for curr, nxt in pairs:
        if curr.coord is None or nxt.coord is None or nxt.start_minute < curr.end_minute:
            continue
        try:
            await estimator.aleg(
                curr.coord,
                nxt.coord,
                depart_datetime(context.event_date, curr.day_offset, curr.end_minute),
            )
        except Exception:  # Google lỗi → luật đồng bộ tự dùng ước lượng
            logger.exception("Không làm ấm được chặng di chuyển cho phòng %s", context.room_id)
