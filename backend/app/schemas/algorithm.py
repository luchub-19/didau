"""Schema Algorithm Engine (CR-12, CR-15, CR-11): tâm nhóm + gợi ý hoà phiếu OMP + khả thi lịch.

Không schema nào ở đây có toạ độ của thành viên (CR-11): `center` là tâm đã làm tròn 3 chữ số.
"""

from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.poi import PoiResponse


class LatLng(BaseModel):
    lat: float
    lng: float


class GroupCenterResponse(BaseModel):
    """`GET /rooms/{id}/group-center` (ALGORITHMS §3). `available:false` khi <2 người chia sẻ vị trí."""

    available: bool
    center: LatLng | None = None
    area_label: str | None = Field(default=None, description='Vd. "Q3" hoặc "Q3 – Phú Nhuận"')
    member_count: int = Field(description="Số thành viên đã chia sẻ vị trí (không gồm điểm hẹn)")
    nearby_pois: list[PoiResponse] = Field(default_factory=list)


class OmpParams(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    lambda_: float = Field(alias="lambda", description="λ — hệ số công bằng")
    k: float = Field(description="k — luỹ thừa phạt cá nhân")


# ── T1.4: OMP + Layered DP đa chặng thống nhất ────────────────────────────────────────────────────
FairnessModeLiteral = Literal["minsum", "balanced", "minmax"]


class OmpStageInput(BaseModel):
    """Một chặng (hoạt động) gửi từ Frontend lên để chạy OMP + Layered DP."""

    activity_id: str = Field(..., min_length=1, max_length=120)
    place_ids: list[UUID] = Field(default_factory=list)
    locked_place_id: UUID | None = None


class OmpRecommendRequest(BaseModel):
    """`POST /rooms/{id}/omp/recommend` — đầu vào đa chặng & chế độ công bằng."""

    stages: list[OmpStageInput] = Field(default_factory=list)
    fairness_mode: FairnessModeLiteral = "balanced"


class OmpMemberTrip(BaseModel):
    """Lộ trình khứ hồi của từng thành viên cho chuỗi quán đề xuất. KHÔNG có toạ độ (CR-11)."""

    member_id: UUID
    nickname: str
    km: float
    minutes: int
    rank: int = Field(description="Hạng theo chi phí tăng dần (1 = đi gần nhất)")
    weight: float = Field(description="Trọng số w_r của hạng đó")


class OmpRecommendResponse(BaseModel):
    """Phản hồi gợi ý đa chặng OMP + Layered DP (T1.4)."""

    available: bool
    reason: Literal["NO_COMPETING_STAGE", "NO_ORIGINS", "NO_PLACE_COORDS"] | None = None
    origin_count: int = 0
    excluded_member_count: int = 0
    fairness_mode: FairnessModeLiteral = "balanced"
    params: OmpParams
    stage_activity_ids: list[str] = Field(default_factory=list)
    recommended_place_ids: list[UUID] = Field(default_factory=list)
    psi: float | None = None
    max_minutes: int | None = None
    total_km: float | None = None
    min_sum_max_minutes: int | None = None
    saved_minutes_vs_minsum: int = 0
    total_combinations: int = 0
    pruned_combinations: int = 0
    estimated: bool = True
    source: str = Field(default="ESTIMATE", description="ESTIMATE | GOOGLE | VALHALLA | MIXED")
    member_round_trips: list[OmpMemberTrip] = Field(default_factory=list)


# ── CR-12 phần 2 (T-87) ──────────────────────────────────────────────────────────────────────────
class FeasibilityLeg(BaseModel):
    """Một cặp mục liên tiếp trên lịch (ALGO-03 §5). `slack_min < 0` = thiếu giờ."""

    from_item_id: UUID
    to_item_id: UUID
    eta_min: int
    margin_min: int
    buffer_min: int
    gap_min: int
    slack_min: int
    distance_km: float
    risk: str = Field(description="SAFE | SOFT_CONFLICT | HIGH_RISK")
    peak: bool
    source: str = Field(description="ESTIMATE | GOOGLE")


class ScheduleFeasibility(BaseModel):
    """`GET /rooms/{id}/schedule/feasibility` — tổng kế hoạch ngày của phòng (`day_offset = 0`)."""

    window_min: int
    required_total_min: int
    buffer_total_min: int
    is_feasible: bool
    legs: list[FeasibilityLeg] = Field(default_factory=list)
    estimated: bool = Field(description="Có chặng nào là ước lượng (không phải Google)")
    item_count: int = Field(description="Số mục lịch đã tính (chỉ ngày của phòng)")
    unknown_leg_count: int = Field(description="Số cặp liên tiếp không tính được vì quán thiếu toạ độ")
