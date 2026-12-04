"""Ảnh chat: upload byte thô của thành viên phòng, phục vụ qua id ngẫu nhiên (repo trong bộ nhớ, không DB)."""

from uuid import UUID, uuid4

import pytest
from fastapi import Header
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_current_member
from app.api.v1.chat_images import get_chat_image_service
from app.api.v1.router import api_router, register_exception_handlers
from app.core.exceptions import UnauthorizedError
from app.core.id_generator import generate_uuid
from app.domain.enums import MemberRole
from app.domain.models import Member
from app.domain.models.chat_image import ChatImage
from app.main import app
from app.repositories.chat_image_repo import IChatImageRepository
from app.services import chat_image_service
from app.services.chat_image_service import ChatImageService, sniff_image_mime

if not any(getattr(r, "prefix", "") == "/api/v1" for r in app.routes):
    app.include_router(api_router)
register_exception_handlers(app)

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 32


class InMemoryChatImageRepo(IChatImageRepository):
    def __init__(self) -> None:
        self.images: dict[UUID, ChatImage] = {}

    async def count_by_room(self, room_id: UUID) -> int:
        return sum(1 for i in self.images.values() if i.room_id == room_id)

    async def create(self, room_id: UUID, uploader_id: UUID, mime: str, data: bytes) -> ChatImage:
        image = ChatImage(
            id=generate_uuid(),
            room_id=room_id,
            uploader_id=uploader_id,
            mime=mime,
            size_bytes=len(data),
            data=data,
        )
        self.images[image.id] = image
        return image

    async def get(self, image_id: UUID) -> ChatImage | None:
        return self.images.get(image_id)


@pytest.fixture
def repo() -> InMemoryChatImageRepo:
    return InMemoryChatImageRepo()


@pytest.fixture
def members() -> dict[str, Member]:
    room_a, room_b = generate_uuid(), generate_uuid()
    return {
        name: Member(
            id=generate_uuid(),
            room_id=room,
            nickname=name,
            role=MemberRole.MEMBER.value,
            token=f"token-{name}",
        )
        for name, room in (("An", room_a), ("Binh", room_a), ("Khach", room_b))
    }


@pytest.fixture
async def client(repo: InMemoryChatImageRepo, members: dict[str, Member]):
    by_token = {m.token: m for m in members.values()}

    async def _member(
        x_member_token: str | None = Header(None, alias="X-Member-Token"),
    ) -> Member:
        if not x_member_token or x_member_token not in by_token:
            raise UnauthorizedError("Invalid token")
        return by_token[x_member_token]

    app.dependency_overrides[get_chat_image_service] = lambda: ChatImageService(repo)
    app.dependency_overrides[get_current_member] = _member
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac
    app.dependency_overrides.clear()


def _upload(client: AsyncClient, member: Member, data: bytes, room_id: UUID | None = None):
    return client.post(
        f"/api/v1/rooms/{room_id or member.room_id}/images",
        content=data,
        headers={"X-Member-Token": member.token, "Content-Type": "image/jpeg"},
    )


def test_sniff_image_mime() -> None:
    assert sniff_image_mime(JPEG) == "image/jpeg"
    assert sniff_image_mime(PNG) == "image/png"
    assert sniff_image_mime(WEBP) == "image/webp"
    assert sniff_image_mime(b"<svg xmlns='http://www.w3.org/2000/svg'/>") is None
    assert sniff_image_mime(b"GIF89a") is None


async def test_upload_then_get_roundtrip(client: AsyncClient, members: dict[str, Member]) -> None:
    res = await _upload(client, members["An"], WEBP)
    assert res.status_code == 201
    body = res.json()
    assert body["mime"] == "image/webp"
    assert body["sizeBytes"] == len(WEBP)

    # GET không cần token; trả đúng byte + header cache vĩnh viễn
    got = await client.get(f"/api/v1/images/{body['id']}")
    assert got.status_code == 200
    assert got.content == WEBP
    assert got.headers["content-type"] == "image/webp"
    assert "immutable" in got.headers["cache-control"]
    assert got.headers["x-content-type-options"] == "nosniff"


async def test_upload_requires_token(client: AsyncClient, members: dict[str, Member]) -> None:
    res = await client.post(f"/api/v1/rooms/{members['An'].room_id}/images", content=JPEG)
    assert res.status_code == 401


async def test_upload_to_other_room_rejected(
    client: AsyncClient, repo: InMemoryChatImageRepo, members: dict[str, Member]
) -> None:
    res = await _upload(client, members["Khach"], JPEG, room_id=members["An"].room_id)
    assert res.status_code == 401
    assert repo.images == {}


async def test_rejects_non_image_even_with_image_content_type(
    client: AsyncClient, members: dict[str, Member]
) -> None:
    res = await _upload(client, members["An"], b"<svg onload='alert(1)'/>")
    assert res.status_code == 422
    assert res.json()["error"]["code"] == "VALIDATION_ERROR"


async def test_rejects_empty_body(client: AsyncClient, members: dict[str, Member]) -> None:
    res = await _upload(client, members["An"], b"")
    assert res.status_code == 422


async def test_rejects_too_large(
    client: AsyncClient, members: dict[str, Member], monkeypatch: pytest.MonkeyPatch
) -> None:
    import app.api.v1.chat_images as route

    monkeypatch.setattr(route, "MAX_CHAT_IMAGE_BYTES", 100)
    res = await _upload(client, members["An"], JPEG + b"\x00" * 200)
    assert res.status_code == 413
    assert res.json()["error"]["code"] == "IMAGE_TOO_LARGE"


async def test_room_cap(
    client: AsyncClient, members: dict[str, Member], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(chat_image_service, "MAX_CHAT_IMAGES_PER_ROOM", 2)
    assert (await _upload(client, members["An"], JPEG)).status_code == 201
    assert (await _upload(client, members["Binh"], PNG)).status_code == 201
    res = await _upload(client, members["An"], JPEG)
    assert res.status_code == 409
    assert res.json()["error"]["code"] == "IMAGE_LIMIT_REACHED"
    # Phòng khác không bị ảnh hưởng
    assert (await _upload(client, members["Khach"], JPEG)).status_code == 201


async def test_rate_limit(client: AsyncClient, members: dict[str, Member]) -> None:
    for _ in range(20):
        assert (await _upload(client, members["An"], JPEG)).status_code == 201
    res = await _upload(client, members["An"], JPEG)
    assert res.status_code == 429


async def test_get_unknown_image_404(client: AsyncClient) -> None:
    res = await client.get(f"/api/v1/images/{uuid4()}")
    assert res.status_code == 404
    assert res.json()["error"]["code"] == "IMAGE_NOT_FOUND"
