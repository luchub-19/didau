from collections.abc import Generator

import pytest

from app.core.rate_limiter import (
    chat_image_upload_limiter,
    chat_message_limiter,
    focus_chat_limiter,
    place_submission_limiter,
    room_creation_limiter,
)


@pytest.fixture(autouse=True)
def reset_rate_limiters() -> Generator[None, None, None]:
    """Tự động reset bộ đếm rate limiter trước và sau mỗi bài test."""
    room_creation_limiter.reset()
    chat_image_upload_limiter.reset()
    chat_message_limiter.reset()
    focus_chat_limiter.reset()
    place_submission_limiter.reset()
    yield
    room_creation_limiter.reset()
    chat_image_upload_limiter.reset()
    chat_message_limiter.reset()
    focus_chat_limiter.reset()
    place_submission_limiter.reset()
