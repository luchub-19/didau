from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class CastVoteRequest(BaseModel):
    """Dữ liệu yêu cầu bỏ phiếu cho địa điểm theo CONTRACTS.md."""

    vote_value: int = Field(
        ...,
        ge=-1,
        le=1,
        description="Giá trị lá phiếu: 1 (Upvote), -1 (Downvote), 0 (Neutral/Hủy)",
    )


class VoteResponse(BaseModel):
    """Dữ liệu phản hồi chuẩn sau khi bỏ/hủy phiếu theo CONTRACTS.md."""

    model_config = ConfigDict(from_attributes=True)

    place_id: UUID
    upvotes: int = 0
    downvotes: int = 0
    score: int = 0
    current_user_vote: int = 0
