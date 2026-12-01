from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class RegisterRequest(BaseModel):
    username: str = Field(..., min_length=2, max_length=30)
    password: str = Field(..., min_length=4, max_length=128)
    display_name: str | None = Field(default=None, max_length=60)


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=40)
    password: str = Field(..., min_length=1, max_length=128)


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str
    display_name: str | None = None
    email: str | None = None
    avatar_url: str | None = None
    auth_provider: str = "local"
    role: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
    last_login_at: datetime | None = None


class AuthResponse(BaseModel):
    user: UserResponse
    token: str


class AuthProvidersResponse(BaseModel):
    google_enabled: bool


class GoogleExchangeRequest(BaseModel):
    code: str = Field(..., min_length=8, max_length=512)


class AdminLoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=40)
    password: str = Field(..., min_length=1, max_length=128)


class AdminLoginResponse(BaseModel):
    token: str
    username: str


class AdminUserUpdateRequest(BaseModel):
    username: str | None = Field(default=None, min_length=2, max_length=30)
    display_name: str | None = Field(default=None, max_length=60)
    role: str | None = Field(default=None, pattern="^(USER|ADMIN)$")
    is_active: bool | None = None
    password: str | None = Field(default=None, min_length=4, max_length=128)


class AdminUserListResponse(BaseModel):
    total: int
    items: list[UserResponse]


class AdminRoomItem(BaseModel):
    id: UUID
    code: str
    title: str
    city: str
    status: str
    event_date: date
    member_count: int
    place_count: int
    vote_count: int
    message_count: int
    online_connections: int
    created_at: datetime
    updated_at: datetime


class AdminRoomListResponse(BaseModel):
    total: int
    items: list[AdminRoomItem]


class AdminRoomMemberItem(BaseModel):
    id: UUID
    nickname: str
    role: str
    is_active: bool
    has_origin: bool
    joined_at: datetime


class AdminRoomPlaceItem(BaseModel):
    id: UUID
    name: str
    address: str | None = None
    category: str
    status: str
    vote_count: int
    created_at: datetime


class AdminRoomDetailResponse(BaseModel):
    id: UUID
    code: str
    title: str
    description: str | None = None
    city: str
    status: str
    event_date: date
    start_minute: int
    end_minute: int
    budget_limit: int | None = None
    online_connections: int
    schedule_count: int
    message_count: int
    created_at: datetime
    updated_at: datetime
    members: list[AdminRoomMemberItem]
    places: list[AdminRoomPlaceItem]


class AdminDailyTrafficPoint(BaseModel):
    day: date
    page_views: int
    api_requests: int
    rooms_created: int


class AdminOnlineRoomItem(BaseModel):
    room_id: UUID
    code: str | None = None
    title: str | None = None
    connections: int


class AdminOverviewTotals(BaseModel):
    rooms: int
    active_rooms: int
    users: int
    active_users: int
    members: int
    places: int
    votes: int
    messages: int
    pois: int
    total_page_views: int
    total_api_requests: int


class AdminOverviewRealtime(BaseModel):
    active_ws_rooms: int
    active_ws_connections: int
    online_rooms: list[AdminOnlineRoomItem]


class AdminOverviewSystem(BaseModel):
    app_env: str
    places_provider: str
    routing_provider: str
    db_status: str


class AdminOverviewResponse(BaseModel):
    totals: AdminOverviewTotals
    realtime: AdminOverviewRealtime
    rooms_by_city: dict[str, int]
    rooms_by_status: dict[str, int]
    daily_traffic: list[AdminDailyTrafficPoint]
    recent_rooms: list[AdminRoomItem]
    recent_users: list[UserResponse]
    system: AdminOverviewSystem


class AdminCleanupRequest(BaseModel):
    older_than_days: int = Field(default=30, ge=0, le=3650)
    empty_only: bool = True
    dry_run: bool = True


class AdminCleanupResponse(BaseModel):
    dry_run: bool
    matched_count: int
    deleted_count: int
    room_codes: list[str]
