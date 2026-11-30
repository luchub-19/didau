"""Schema lấy toạ độ cho quán tự thêm (T4.2, CONTRACTS mục 39–40)."""

from pydantic import BaseModel, Field


class LocateCandidate(BaseModel):
    """Một ứng viên toạ độ khi tìm theo địa chỉ (Nominatim/OSM)."""

    name: str | None = None
    address: str | None = None
    latitude: float
    longitude: float


class LocateLinkRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=2000, description="Link Google Maps / OSM / Apple Maps")


class LocateLinkResponse(BaseModel):
    """Toạ độ đọc từ link; `latitude/longitude = null` khi link không chứa toạ độ (vẫn có thể có `name`)."""

    latitude: float | None = None
    longitude: float | None = None
    name: str | None = None
