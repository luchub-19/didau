from abc import ABC, abstractmethod
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.domain.models.chat_image import ChatImage
from app.repositories.base import BaseRepository


class IChatImageRepository(ABC):
    """Interface lưu/đọc ảnh gửi trong thảo luận quán."""

    @abstractmethod
    async def count_by_room(self, room_id: UUID) -> int:
        """Đếm số ảnh đã lưu của phòng (để chặn trần mỗi phòng)."""

    @abstractmethod
    async def create(
        self, room_id: UUID, uploader_id: UUID, mime: str, data: bytes
    ) -> ChatImage:
        """Lưu ảnh mới, trả về bản ghi có `id`."""

    @abstractmethod
    async def get(self, image_id: UUID) -> ChatImage | None:
        """Lấy ảnh theo id (None nếu không có)."""


class ChatImageRepository(BaseRepository, IChatImageRepository):
    """Hiện thực hoá IChatImageRepository với SQLAlchemy 2.0 Async."""

    def __init__(self, session: AsyncSession) -> None:
        super().__init__(session)

    async def count_by_room(self, room_id: UUID) -> int:
        stmt = select(func.count()).select_from(ChatImage).where(ChatImage.room_id == room_id)
        return int((await self.session.execute(stmt)).scalar_one())

    async def create(
        self, room_id: UUID, uploader_id: UUID, mime: str, data: bytes
    ) -> ChatImage:
        image = ChatImage(
            room_id=room_id,
            uploader_id=uploader_id,
            mime=mime,
            size_bytes=len(data),
            data=data,
        )
        self.session.add(image)
        await self.session.flush()
        return image

    async def get(self, image_id: UUID) -> ChatImage | None:
        return await self.session.get(ChatImage, image_id)
