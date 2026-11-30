"""Lấy toạ độ cho quán tự thêm (T4.2): tìm theo địa chỉ + đọc link bản đồ. Không lưu gì; chỉ thành viên phòng gọi được
(để endpoint không thành proxy Nominatim/redirect mở cho mọi người)."""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from app.api.deps import ensure_room_access, get_current_member
from app.domain.enums import CityCode
from app.domain.models.member import Member
from app.schemas.locate import LocateCandidate, LocateLinkRequest, LocateLinkResponse
from app.services.locate_service import resolve_map_link, search_address
from app.services.nominatim_service import NominatimService, get_nominatim_service

router = APIRouter(prefix="/rooms/{room_id}/locate", tags=["Locate"])


@router.get("/search", response_model=list[LocateCandidate], summary="Tìm toạ độ theo địa chỉ (Nominatim)")
async def locate_search(
    room_id: UUID,
    current_member: Annotated[Member, Depends(get_current_member)],
    service: Annotated[NominatimService, Depends(get_nominatim_service)],
    q: Annotated[str, Query(min_length=3, max_length=200, description="Địa chỉ hoặc tên địa điểm")],
    city: Annotated[CityCode | None, Query(description="Khung thành phố của phòng (CR-18)")] = None,
) -> list[LocateCandidate]:
    """≤ 5 ứng viên trong khung thành phố. Client chỉ gọi khi người dùng bấm Tìm (luật Nominatim: không autocomplete)."""
    ensure_room_access(current_member, room_id)
    rows = await search_address(service, q.strip(), city.value if city else None)
    return [LocateCandidate.model_validate(r) for r in rows]


@router.post("/link", response_model=LocateLinkResponse, summary="Đọc toạ độ từ link bản đồ")
async def locate_link(
    room_id: UUID,
    payload: LocateLinkRequest,
    current_member: Annotated[Member, Depends(get_current_member)],
) -> LocateLinkResponse:
    """Link dài đọc tại chỗ; link rút gọn Google mở rộng qua redirect (chỉ host Google)."""
    ensure_room_access(current_member, room_id)
    parsed = await resolve_map_link(payload.url)
    return LocateLinkResponse(latitude=parsed.latitude, longitude=parsed.longitude, name=parsed.name)
