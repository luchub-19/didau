from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import ensure_room_access, get_current_member, get_db
from app.domain.models.member import Member
from app.repositories.chat_image_repo import ChatImageRepository
from app.services.chat_image_service import (
    MAX_CHAT_IMAGE_BYTES,
    ChatImageService,
    ChatImageTooLargeError,
)

router = APIRouter(tags=["Chat images"])


class ChatImageUploadResponse(BaseModel):
    id: str
    mime: str
    sizeBytes: int


def get_chat_image_service(
    db: Annotated[AsyncSession, Depends(get_db)],
) -> ChatImageService:
    return ChatImageService(ChatImageRepository(db))


async def _read_body_capped(request: Request) -> bytes:
    """Đọc body thô nhưng dừng ngay khi vượt trần, để client gửi file khổng lồ không chiếm RAM."""
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > MAX_CHAT_IMAGE_BYTES:
        raise ChatImageTooLargeError()
    chunks: list[bytes] = []
    total = 0
    async for chunk in request.stream():
        total += len(chunk)
        if total > MAX_CHAT_IMAGE_BYTES:
            raise ChatImageTooLargeError()
        chunks.append(chunk)
    return b"".join(chunks)


@router.post(
    "/rooms/{room_id}/images",
    response_model=ChatImageUploadResponse,
    status_code=status.HTTP_201_CREATED,
)
async def upload_chat_image(
    room_id: UUID,
    request: Request,
    current_member: Annotated[Member, Depends(get_current_member)],
    service: Annotated[ChatImageService, Depends(get_chat_image_service)],
) -> ChatImageUploadResponse:
    """Nhận byte ảnh thô (body = file, Content-Type image/*) của thành viên phòng, trả `id` để gắn vào tin nhắn."""
    ensure_room_access(current_member, room_id)
    data = await _read_body_capped(request)
    image = await service.upload(room_id, current_member, data)
    return ChatImageUploadResponse(id=str(image.id), mime=image.mime, sizeBytes=image.size_bytes)


@router.get("/images/{image_id}")
async def get_chat_image(
    image_id: UUID,
    service: Annotated[ChatImageService, Depends(get_chat_image_service)],
) -> Response:
    """Phục vụ ảnh chat. Không cần token: id ngẫu nhiên 128-bit là "khoá"; ảnh không đổi nên cache vĩnh viễn."""
    image = await service.get(image_id)
    return Response(
        content=image.data,
        media_type=image.mime,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
        },
    )
