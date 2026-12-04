from collections import Counter
from datetime import datetime
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_db
from app.api.v1.admin import require_admin
from app.domain.models.product_feedback import ProductFeedback

router = APIRouter(tags=["Feedback"])


class ProductFeedbackCreateRequest(BaseModel):
    room_id: str | None = Field(default=None, max_length=64)
    room_title: str | None = Field(default=None, max_length=200)
    rating: int = Field(ge=1, le=5)
    friendliness: str = Field(min_length=1, max_length=64)
    clarity: str = Field(min_length=1, max_length=64)
    favorite_features: list[str] = Field(default_factory=list, max_length=10)
    recommend: str = Field(min_length=1, max_length=64)
    comment: str = Field(default="", max_length=500)
    answers: dict[str, Any] | None = Field(default=None)
    lang: str = Field(default="vi", max_length=8)


class ProductFeedbackItemResponse(BaseModel):
    id: str
    room_id: str | None
    room_title: str | None
    rating: int
    friendliness: str
    clarity: str
    favorite_features: list[str]
    recommend: str
    comment: str
    answers: dict[str, Any] | None = None
    lang: str
    created_at: datetime


class AdminFeedbackSummaryResponse(BaseModel):
    total: int
    avg_rating: float
    positive_rate_pct: float
    recommend_rate_pct: float
    rating_counts: dict[str, int]
    friendliness_counts: dict[str, int]
    clarity_counts: dict[str, int]
    feature_counts: dict[str, int]
    recommend_counts: dict[str, int]
    criteria_averages: dict[str, float]
    items: list[ProductFeedbackItemResponse]


@router.post(
    "/feedback",
    response_model=ProductFeedbackItemResponse,
    status_code=status.HTTP_201_CREATED,
)
async def submit_product_feedback(
    body: ProductFeedbackCreateRequest,
    session: Annotated[AsyncSession, Depends(get_db)],
) -> ProductFeedbackItemResponse:
    row = ProductFeedback(
        room_id=body.room_id,
        room_title=body.room_title,
        rating=body.rating,
        friendliness=body.friendliness,
        clarity=body.clarity,
        favorite_features=[str(f)[:64] for f in body.favorite_features],
        recommend=body.recommend,
        comment=body.comment.strip(),
        answers=body.answers,
        lang=body.lang,
    )
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return ProductFeedbackItemResponse(
        id=str(row.id),
        room_id=row.room_id,
        room_title=row.room_title,
        rating=row.rating,
        friendliness=row.friendliness,
        clarity=row.clarity,
        favorite_features=list(row.favorite_features or []),
        recommend=row.recommend,
        comment=row.comment,
        answers=row.answers,
        lang=row.lang,
        created_at=row.created_at,
    )


@router.get("/admin/feedback", response_model=AdminFeedbackSummaryResponse)
async def list_admin_feedback(
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
    limit: int = Query(default=100, ge=1, le=500),
) -> AdminFeedbackSummaryResponse:
    rows = (
        await session.execute(
            select(ProductFeedback).order_by(ProductFeedback.created_at.desc())
        )
    ).scalars().all()

    total = len(rows)
    rating_counts = {str(star): 0 for star in range(1, 6)}
    friendliness_counter: Counter[str] = Counter()
    clarity_counter: Counter[str] = Counter()
    feature_counter: Counter[str] = Counter()
    recommend_counter: Counter[str] = Counter()

    rating_sum = 0
    positive_count = 0
    recommend_positive = 0
    criteria_sums: dict[str, float] = {}
    criteria_counts: dict[str, int] = {}

    for row in rows:
        rating_sum += row.rating
        if row.rating >= 4:
            positive_count += 1
        key = str(row.rating)
        if key in rating_counts:
            rating_counts[key] += 1
        friendliness_counter[row.friendliness] += 1
        clarity_counter[row.clarity] += 1
        recommend_counter[row.recommend] += 1
        if row.recommend in ("definitely", "gladly"):
            recommend_positive += 1
        for feat in row.favorite_features or []:
            feature_counter[str(feat)] += 1
        if isinstance(row.answers, dict):
            for k, v in row.answers.items():
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    criteria_sums[k] = criteria_sums.get(k, 0.0) + float(v)
                    criteria_counts[k] = criteria_counts.get(k, 0) + 1

    avg_rating = round(rating_sum / total, 2) if total > 0 else 0.0
    positive_rate_pct = round((positive_count / total) * 100, 1) if total > 0 else 0.0
    recommend_rate_pct = round((recommend_positive / total) * 100, 1) if total > 0 else 0.0
    criteria_averages = {
        k: round(criteria_sums[k] / criteria_counts[k], 2)
        for k in criteria_sums
        if criteria_counts.get(k, 0) > 0
    }

    items = [
        ProductFeedbackItemResponse(
            id=str(r.id),
            room_id=r.room_id,
            room_title=r.room_title,
            rating=r.rating,
            friendliness=r.friendliness,
            clarity=r.clarity,
            favorite_features=list(r.favorite_features or []),
            recommend=r.recommend,
            comment=r.comment,
            answers=r.answers if isinstance(r.answers, dict) else None,
            lang=r.lang,
            created_at=r.created_at,
        )
        for r in rows[:limit]
    ]

    return AdminFeedbackSummaryResponse(
        total=total,
        avg_rating=avg_rating,
        positive_rate_pct=positive_rate_pct,
        recommend_rate_pct=recommend_rate_pct,
        rating_counts=rating_counts,
        friendliness_counts=dict(friendliness_counter),
        clarity_counts=dict(clarity_counter),
        feature_counts=dict(feature_counter),
        recommend_counts=dict(recommend_counter),
        criteria_averages=criteria_averages,
        items=items,
    )


@router.delete("/admin/feedback/{feedback_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_admin_feedback(
    feedback_id: UUID,
    _admin: Annotated[str, Depends(require_admin)],
    session: Annotated[AsyncSession, Depends(get_db)],
) -> None:
    await session.execute(delete(ProductFeedback).where(ProductFeedback.id == feedback_id))
    await session.commit()
