import logging
from typing import Any
from uuid import UUID

from app.core.exceptions import (
    PlaceNotFoundError,
    RoomNotFoundError,
    RoomStatusInvalidError,
    ValidationError,
)
from app.domain.enums import RoomStatus
from app.domain.patterns.event_bus import IEventBus, VoteCastEvent
from app.repositories import IMemberRepository, IPlaceRepository, IRoomRepository, IVoteRepository
from app.services.state_version import publish_versioned

logger = logging.getLogger(__name__)


class VotingService:
    """Application Service quản lý nghiệp vụ bỏ phiếu và hủy phiếu (không khóa cứng toàn phòng)."""

    def __init__(
        self,
        vote_repo: IVoteRepository,
        place_repo: IPlaceRepository,
        room_repo: IRoomRepository,
        member_repo: IMemberRepository,
        event_bus: IEventBus,
    ) -> None:
        self.vote_repo = vote_repo
        self.place_repo = place_repo
        self.room_repo = room_repo
        self.member_repo = member_repo
        self.event_bus = event_bus

    async def _get_vote_summary_for_place(
        self,
        room_id: UUID,
        place_id: UUID,
    ) -> dict[str, int]:
        """Lấy tổng hợp điểm vote cho một địa điểm cụ thể."""
        summary = await self.vote_repo.get_vote_summary_by_room(room_id)
        return summary.get(place_id, {"upvotes": 0, "downvotes": 0, "score": 0})

    async def _ensure_room_votable(self, room_id: UUID, error_message: str) -> None:
        room = await self.room_repo.get_by_id(room_id)
        if room is None:
            raise RoomNotFoundError(
                message="Không tìm thấy phòng với mã yêu cầu.",
                details={"room_id": str(room_id)},
            )

        room_status_str = (
            room.status.value if isinstance(room.status, RoomStatus) else str(room.status)
        )
        if room_status_str in (
            RoomStatus.COMPLETED.value,
            RoomStatus.ARCHIVED.value,
        ):
            raise RoomStatusInvalidError(
                message=error_message,
                details={"room_id": str(room_id), "status": room_status_str},
            )

    async def cast_vote(
        self,
        room_id: UUID,
        place_id: UUID,
        member_id: UUID,
        vote_value: int,
    ) -> dict[str, Any]:
        """Bỏ phiếu hoặc thay đổi phiếu cho một địa điểm."""
        if vote_value not in (1, -1, 0):
            raise ValidationError(
                message="Giá trị phiếu bầu phải là 1, -1 hoặc 0.",
                details={"vote_value": vote_value},
            )

        await self._ensure_room_votable(
            room_id,
            "Không thể bỏ phiếu trong phòng đã hoàn tất hoặc lưu trữ.",
        )

        place = await self.place_repo.get_by_id(place_id)
        if place is None or place.room_id != room_id:
            raise PlaceNotFoundError(
                message="Không tìm thấy địa điểm được yêu cầu trong phòng này.",
                details={"place_id": str(place_id), "room_id": str(room_id)},
            )

        await self.vote_repo.upsert_vote(
            place_id=place_id,
            member_id=member_id,
            vote_value=vote_value,
        )

        vote_summary = await self._get_vote_summary_for_place(room_id, place_id)

        event = VoteCastEvent(
            room_id=room_id,
            place_id=place_id,
            member_id=member_id,
            vote_value=vote_value,
            upvotes=vote_summary["upvotes"],
            downvotes=vote_summary["downvotes"],
            score=vote_summary["score"],
        )
        await publish_versioned(self.room_repo, self.event_bus, event)

        logger.info(
            "Thành viên %s đã bỏ phiếu %d cho địa điểm %s trong phòng %s",
            member_id,
            vote_value,
            place_id,
            room_id,
        )

        return {
            "place_id": place_id,
            "upvotes": vote_summary["upvotes"],
            "downvotes": vote_summary["downvotes"],
            "score": vote_summary["score"],
            "current_user_vote": vote_value,
        }

    async def retract_vote(
        self,
        room_id: UUID,
        place_id: UUID,
        member_id: UUID,
    ) -> dict[str, Any]:
        """Rút/Hủy lá phiếu bầu của thành viên cho một địa điểm."""
        await self._ensure_room_votable(
            room_id,
            "Không thể rút phiếu trong phòng đã hoàn tất hoặc lưu trữ.",
        )

        place = await self.place_repo.get_by_id(place_id)
        if place is None or place.room_id != room_id:
            raise PlaceNotFoundError(
                message="Không tìm thấy địa điểm được yêu cầu trong phòng này.",
                details={"place_id": str(place_id), "room_id": str(room_id)},
            )

        await self.vote_repo.delete_vote(place_id=place_id, member_id=member_id)

        vote_summary = await self._get_vote_summary_for_place(room_id, place_id)

        event = VoteCastEvent(
            room_id=room_id,
            place_id=place_id,
            member_id=member_id,
            vote_value=0,
            upvotes=vote_summary["upvotes"],
            downvotes=vote_summary["downvotes"],
            score=vote_summary["score"],
        )
        await publish_versioned(self.room_repo, self.event_bus, event)

        logger.info(
            "Thành viên %s đã rút phiếu bầu cho địa điểm %s trong phòng %s",
            member_id,
            place_id,
            room_id,
        )

        return {
            "place_id": place_id,
            "upvotes": vote_summary["upvotes"],
            "downvotes": vote_summary["downvotes"],
            "score": vote_summary["score"],
            "current_user_vote": 0,
        }
