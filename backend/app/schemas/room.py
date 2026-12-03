from datetime import date, datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.domain.enums import CityCode, RoomStatus, TieBreakStrategyName
from app.schemas.member import RoomDetailMemberResponse, SelfMemberResponse


class CreateRoomRequest(BaseModel):
    """Payload tạo phòng mới theo CONTRACTS.md."""

    title: str = Field(..., min_length=1, max_length=255, description="Tiêu đề buổi đi chơi")
    description: str | None = Field(default=None, description="Mô tả chi tiết")
    event_date: date = Field(..., description="Ngày diễn ra sự kiện (YYYY-MM-DD)")
    creator_nickname: str = Field(
        ..., min_length=1, max_length=100, description="Biệt danh người tạo (Host)"
    )
    creator_avatar_url: str | None = Field(default=None, description="URL avatar người tạo")
    budget_limit: int | None = Field(default=None, ge=0, description="Hạn mức ngân sách (VNĐ)")
    tie_break_strategy: TieBreakStrategyName | str = Field(
        default=TieBreakStrategyName.TRAVEL_TIME,
        description="Chiến lược phân định hòa phiếu (mặc định TRAVEL_TIME — CR-12)",
    )
    city: CityCode | str = Field(
        default=CityCode.HCM,
        description="Thành phố tổ chức (HCM | HN)",
    )
    origin_lat: float | None = Field(
        default=None, ge=-90.0, le=90.0, description="Vĩ độ điểm tập trung/hẹn"
    )
    origin_lng: float | None = Field(
        default=None, ge=-180.0, le=180.0, description="Kinh độ điểm tập trung/hẹn"
    )
    start_minute: int = Field(
        default=1020,
        ge=0,
        le=1439,
        description="Giờ bắt đầu khung thời gian phòng (phút)",
    )
    end_minute: int = Field(
        default=1380,
        ge=0,
        le=1439,
        description="Giờ kết thúc khung thời gian phòng (phút)",
    )
    max_places_per_member: int | None = Field(
        default=2,
        ge=1,
        le=10,
        description="Số quán tối đa mỗi người được đề xuất (CR-14); null = không giới hạn",
    )


class UpdateRoomRequest(BaseModel):
    """Payload cập nhật cấu hình phòng (PATCH) theo CR-02."""

    title: str | None = Field(default=None, min_length=1, max_length=255)
    description: str | None = None
    event_date: date | None = None
    budget_limit: int | None = Field(default=None, ge=0)
    tie_break_strategy: TieBreakStrategyName | str | None = None
    city: CityCode | str | None = None
    origin_lat: float | None = Field(default=None, ge=-90.0, le=90.0)
    origin_lng: float | None = Field(default=None, ge=-180.0, le=180.0)
    start_minute: int | None = Field(default=None, ge=0, le=1439)
    end_minute: int | None = Field(default=None, ge=0, le=1439)
    max_places_per_member: int | None = Field(
        default=None,
        ge=1,
        le=10,
        description="Giới hạn quán mỗi người (CR-14); gửi null tường minh = bỏ giới hạn",
    )


class RoomResponse(BaseModel):
    """Thông tin phòng chuẩn theo CONTRACTS.md."""

    id: UUID
    code: str
    title: str
    description: str | None = None
    event_date: date
    status: RoomStatus | str = RoomStatus.PLANNING
    tie_break_strategy: TieBreakStrategyName | str = TieBreakStrategyName.EARLIEST_SUBMISSION
    budget_limit: int | None = None
    city: str = CityCode.HCM.value
    origin_lat: float | None = None
    origin_lng: float | None = None
    start_minute: int = 1020
    end_minute: int = 1380
    activities: list[dict[str, Any]] | None = None
    max_places_per_member: int | None = None
    state_version: int = 0
    created_at: datetime
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class CreateRoomResponse(BaseModel):
    """Kết quả phản hồi khi tạo phòng mới thành công (201 Created)."""

    room: RoomResponse
    creator_member: SelfMemberResponse
    member_token: str


class JoinRoomRequest(BaseModel):
    """Payload tham gia phòng theo CONTRACTS.md."""

    room_code: str = Field(..., min_length=1, max_length=10, description="Mã chia sẻ phòng")
    nickname: str = Field(..., min_length=1, max_length=100, description="Biệt danh thành viên")
    avatar_url: str | None = Field(default=None, description="URL avatar thành viên")


class JoinRoomResponse(BaseModel):
    """Kết quả phản hồi khi tham gia phòng thành công (200 OK)."""

    room: RoomResponse
    member: SelfMemberResponse
    member_token: str


class RoomDetailResponse(BaseModel):
    """Thông tin chi tiết toàn diện của phòng (GET /api/v1/rooms/{room_id})."""

    id: UUID
    code: str
    title: str
    description: str | None = None
    event_date: date
    status: RoomStatus | str = RoomStatus.PLANNING
    tie_break_strategy: TieBreakStrategyName | str = TieBreakStrategyName.EARLIEST_SUBMISSION
    budget_limit: int | None = None
    city: str = CityCode.HCM.value
    origin_lat: float | None = None
    origin_lng: float | None = None
    start_minute: int = 1020
    end_minute: int = 1380
    activities: list[dict[str, Any]] | None = None
    max_places_per_member: int | None = None
    state_version: int = 0
    members: list[RoomDetailMemberResponse] = Field(default_factory=list)
    total_places: int = 0
    created_at: datetime
    updated_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class UpdateRoomActivitiesRequest(BaseModel):
    """Payload đồng bộ danh sách chặng (activities) của phòng."""

    activities: list[dict[str, Any]] = Field(default_factory=list, max_length=50)


class RoomActivitiesResponse(BaseModel):
    """Phản hồi sau khi đồng bộ danh sách chặng của phòng."""

    room_id: UUID
    activities: list[dict[str, Any]] = Field(default_factory=list)
