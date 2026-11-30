import asyncio
import json
import logging
from typing import Any
from uuid import UUID

from fastapi import APIRouter, Query, WebSocket, WebSocketDisconnect, status
from pydantic import ValidationError

from app.api.deps import get_event_bus
from app.config import get_settings
from app.core.database import AsyncSessionLocal
from app.core.rate_limiter import chat_message_limiter, presence_update_limiter
from app.core.time_utils import now_utc
from app.domain.patterns.event_bus.handlers import register_websocket_broadcast_handlers
from app.repositories import (
    ConflictRepository,
    MemberRepository,
    PlaceRepository,
    RoomRepository,
    ScheduleRepository,
    VoteRepository,
)
from app.schemas.conflict import ConflictResponse
from app.schemas.member import MemberResponse, SelfMemberResponse
from app.schemas.place import PlaceResponse
from app.schemas.room import RoomResponse
from app.schemas.schedule import ScheduleItemResponse
from app.schemas.websocket import PresenceUpdatePayload
from app.services.conflict_service import ConflictService
from app.services.member_service import MemberService
from app.services.place_service import PlaceService
from app.services.room_service import RoomService
from app.services.schedule_service import ScheduleService
from app.services.websocket_manager import get_websocket_manager

logger = logging.getLogger(__name__)

router = APIRouter(tags=["WebSocket"])

_session_factory = AsyncSessionLocal


def get_session_factory():
    return _session_factory


def set_session_factory(factory):
    global _session_factory
    _session_factory = factory



async def _authenticate_socket_member(
    token: str | None,
    room_id: UUID,
) -> tuple[bool, str, Any | None, str]:
    """Xác thực token thành viên khi kết nối WebSocket."""
    if not token or not str(token).strip():
        return False, "Thiếu member_token xác thực.", None, "UNAUTHORIZED"

    async with get_session_factory()() as session:
        member_service = MemberService(member_repo=MemberRepository(session))
        member = await member_service.get_by_token(token.strip())
        if member is None:
            return (
                False,
                "Token không hợp lệ hoặc thành viên không tồn tại.",
                None,
                "UNAUTHORIZED",
            )

        if str(member.room_id) != str(room_id):
            return (
                False,
                "Thành viên không thuộc phòng này.",
                None,
                "FORBIDDEN",
            )

        return True, "", member, ""


async def _gather_room_state_sync(room_id: UUID, current_member_id: UUID) -> dict[str, Any]:
    """Thu thập toàn bộ trạng thái dữ liệu phòng khi vừa kết nối hoặc yêu cầu SUBSCRIBE_ROOM."""
    async with get_session_factory()() as session:
        event_bus = get_event_bus()
        room_repo = RoomRepository(session)
        member_repo = MemberRepository(session)
        place_repo = PlaceRepository(session)
        vote_repo = VoteRepository(session)
        schedule_repo = ScheduleRepository(session)
        conflict_repo = ConflictRepository(session)

        room_service = RoomService(
            room_repo=room_repo,
            member_repo=member_repo,
            event_bus=event_bus,
            place_repo=place_repo,
        )
        member_service = MemberService(member_repo=member_repo)
        place_service = PlaceService(
            place_repo=place_repo,
            room_repo=room_repo,
            vote_repo=vote_repo,
            event_bus=event_bus,
        )
        schedule_service = ScheduleService(
            schedule_repo=schedule_repo,
            place_repo=place_repo,
            room_repo=room_repo,
            event_bus=event_bus,
        )
        conflict_service = ConflictService(
            conflict_repo=conflict_repo,
            room_repo=room_repo,
            place_repo=place_repo,
            schedule_repo=schedule_repo,
            event_bus=event_bus,
            vote_repo=vote_repo,
        )

        room_details = await room_service.get_room_details(room_id)
        members = await member_service.list_by_room(room_id)
        places = await place_service.list_places(room_id, current_member_id)
        schedule = await schedule_service.get_schedule(room_id)
        conflicts = await conflict_service.list_conflicts(room_id)

        room_payload = {
            k: v for k, v in room_details.items() if k not in ("members", "total_places")
        }

        return {
            "room": (
                RoomResponse.model_validate(room_payload).model_dump(mode="json")
                if room_payload
                else {}
            ),
            "members": [
                # Riêng tư (CR-11): chỉ mục của chính người nhận có toạ độ; người khác chỉ has_origin
                (SelfMemberResponse if m.id == current_member_id else MemberResponse)
                .model_validate(m)
                .model_dump(mode="json")
                for m in members
            ],
            "places": [
                PlaceResponse.model_validate(p).model_dump(mode="json")
                for p in places
            ],
            "schedule": [
                ScheduleItemResponse.model_validate(s).model_dump(mode="json")
                for s in schedule
            ],
            "conflicts": [
                ConflictResponse.model_validate(c).model_dump(mode="json")
                for c in conflicts
            ],
        }


async def _load_state_version(room_id: UUID) -> int:
    """Đọc state_version hiện tại của phòng từ DB (CR-13)."""
    async with get_session_factory()() as session:
        return await RoomRepository(session).get_state_version(room_id)


def _presence_envelope(member_id: UUID, focus: dict[str, Any] | None) -> dict[str, Any]:
    """Envelope PRESENCE_UPDATED (CR-08)."""
    return {
        "type": "PRESENCE_UPDATED",
        "payload": {"member_id": str(member_id), "focus": focus},
        "ts": int(now_utc().timestamp() * 1000),
    }


async def _handle_websocket_room(
    websocket: WebSocket,
    room_id: UUID,
    token: str | None = None,
) -> None:
    """Xử lý vòng đời kết nối WebSocket cho phòng theo CONTRACTS.md."""
    # 0. Kiểm tra Origin header theo ALLOWED_ORIGINS
    origin = websocket.headers.get("origin")
    if origin:
        allowed = get_settings().cors_origins
        norm_origin = origin.rstrip("/")
        is_allowed = "*" in allowed or any(a == "*" or a.rstrip("/") == norm_origin for a in allowed)
        if not is_allowed:
            logger.warning("WebSocket từ chối kết nối do Origin không hợp lệ: %s", origin)
            await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
            return

    # 1. Xác thực token thành viên
    is_valid, err_msg, member, err_code = await _authenticate_socket_member(token, room_id)
    if not is_valid:
        await websocket.accept()
        await websocket.send_json(
            {
                "type": "ERROR",
                "payload": {"code": err_code, "message": err_msg},
                "ts": int(now_utc().timestamp() * 1000),
            }
        )
        await websocket.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    # 2. Chấp nhận kết nối và đăng ký vào WebSocketConnectionManager
    await websocket.accept()
    ws_manager = get_websocket_manager()
    await ws_manager.connect(room_id, member.id, websocket)

    # Seed state_version đã biết của phòng để đóng dấu các tin không đổi trạng thái (CR-13)
    ws_manager.note_state_version(room_id, await _load_state_version(room_id))

    async def _send(message: dict[str, Any]) -> None:
        """Gửi tin cho riêng kết nối này, đính state_version hiện tại của phòng (CR-13)."""
        await websocket.send_json(ws_manager.stamp(room_id, message))

    # 3. Server WebSocket gửi ping mỗi 25 giây
    async def _server_ping_loop() -> None:
        try:
            while True:
                await asyncio.sleep(25)
                await _send(
                    {
                        "type": "PING",
                        "payload": {},
                        "ts": int(now_utc().timestamp() * 1000),
                    }
                )
        except (asyncio.CancelledError, WebSocketDisconnect, RuntimeError, OSError):
            logger.debug("Ping loop dừng: socket đã đóng hoặc task bị huỷ.")

    ping_task = asyncio.create_task(_server_ping_loop())

    try:
        while True:
            raw_text = await websocket.receive_text()
            if not raw_text:
                continue

            try:
                data = json.loads(raw_text)
            except json.JSONDecodeError:
                await _send(
                    {
                        "type": "ERROR",
                        "payload": {
                            "code": "INVALID_JSON",
                            "message": "Định dạng JSON gửi lên không hợp lệ.",
                        },
                        "ts": int(now_utc().timestamp() * 1000),
                    }
                )
                continue

            msg_type = str(data.get("type", "")).strip().upper()
            payload = data.get("payload", {})

            # Heartbeat PING -> PONG
            if msg_type == "PING":
                await _send(
                    {
                        "type": "PONG",
                        "payload": {},
                        "ts": int(now_utc().timestamp() * 1000),
                    }
                )

            elif msg_type == "PONG":
                pass

            # Đồng bộ toàn diện trạng thái phòng
            elif msg_type == "SUBSCRIBE_ROOM":
                state = await _gather_room_state_sync(room_id, member.id)
                sync_version = int(state["room"].get("state_version") or 0)
                state["state_version"] = sync_version
                ws_manager.note_state_version(room_id, sync_version)
                await _send(
                    {
                        "type": "ROOM_STATE_SYNC",
                        "payload": state,
                        "ts": int(now_utc().timestamp() * 1000),
                        "state_version": sync_version,
                    }
                )

            # Báo hiệu thành viên đang nhập địa điểm
            elif msg_type == "TYPING_PLACE":
                is_typing = bool(payload.get("is_typing", True))
                await ws_manager.broadcast_to_room(
                    room_id,
                    {
                        "type": "TYPING_PLACE",
                        "payload": {
                            "member_id": str(member.id),
                            "nickname": member.nickname,
                            "is_typing": is_typing,
                        },
                        "ts": int(now_utc().timestamp() * 1000),
                    },
                    exclude_member_id=member.id,
                )

            # Focus Discussion (T2.1): chat:send -> validate -> rate limit -> persist + retention -> broadcast chat:new
            elif msg_type == "CHAT:SEND":
                if not isinstance(payload, dict):
                    payload = {}
                raw_client_id = payload.get("clientMessageId")
                client_message_id = (
                    str(raw_client_id)[:80] if isinstance(raw_client_id, str) and raw_client_id else None
                )
                try:
                    from app.schemas.discussion import DiscussionError, parse_uuid_field
                    from app.services.discussion_service import DiscussionService

                    target_uuid = parse_uuid_field(payload.get("targetId"), "targetId")
                    async with _session_factory() as session:
                        service = DiscussionService(session)
                        msg_resp = await service.send_message(
                            room_id=room_id,
                            member=member,
                            target_id=target_uuid,
                            raw_content=payload.get("content"),
                            raw_tag=payload.get("tag"),
                            client_message_id=client_message_id,
                        )
                        await session.commit()

                    await ws_manager.broadcast_to_room(
                        room_id,
                        {
                            "type": "chat:new",
                            "payload": msg_resp.model_dump(mode="json"),
                            "ts": int(now_utc().timestamp() * 1000),
                        },
                    )
                except DiscussionError as exc:
                    err_payload: dict[str, Any] = {
                        "event": "chat:error",
                        "code": exc.code,
                        "message": exc.message,
                    }
                    if exc.retry_after_ms is not None:
                        err_payload["retryAfterMs"] = exc.retry_after_ms
                    if client_message_id is not None:
                        err_payload["clientMessageId"] = client_message_id
                    await _send(
                        {
                            "type": "chat:error",
                            "payload": err_payload,
                            "ts": int(now_utc().timestamp() * 1000),
                        }
                    )
                except Exception:
                    logger.exception("Lỗi xử lý chat:send cho phòng %s", room_id)
                    err_payload = {
                        "event": "chat:error",
                        "code": "INTERNAL_ERROR",
                        "message": "Không thể gửi tin nhắn lúc này. Vui lòng thử lại.",
                    }
                    if client_message_id is not None:
                        err_payload["clientMessageId"] = client_message_id
                    await _send(
                        {
                            "type": "chat:error",
                            "payload": err_payload,
                            "ts": int(now_utc().timestamp() * 1000),
                        }
                    )

            # Focus Discussion (T2.1): note:update -> cùng service/validation/persistence với PATCH -> broadcast note:updated
            elif msg_type == "NOTE:UPDATE":
                if not isinstance(payload, dict):
                    payload = {}
                try:
                    from app.schemas.discussion import DiscussionError, parse_uuid_field
                    from app.services.discussion_service import DiscussionService

                    target_uuid = parse_uuid_field(payload.get("targetId"), "targetId")
                    async with _session_factory() as session:
                        service = DiscussionService(session)
                        note_resp = await service.update_venue_note(
                            room_id=room_id,
                            member=member,
                            venue_id=target_uuid,
                            raw_content=payload.get("content"),
                        )
                        await session.commit()

                    await ws_manager.broadcast_to_room(
                        room_id,
                        {
                            "type": "note:updated",
                            "payload": {
                                "roomId": str(room_id),
                                "targetId": note_resp.venueId,
                                "content": note_resp.content,
                                "updatedBy": note_resp.updatedBy,
                                "updatedAt": note_resp.updatedAt,
                            },
                            "ts": int(now_utc().timestamp() * 1000),
                        },
                    )
                except DiscussionError as exc:
                    await _send(
                        {
                            "type": "chat:error",
                            "payload": {
                                "event": "chat:error",
                                "code": exc.code,
                                "message": exc.message,
                            },
                            "ts": int(now_utc().timestamp() * 1000),
                        }
                    )
                except Exception:
                    logger.exception("Lỗi xử lý note:update cho phòng %s", room_id)
                    await _send(
                        {
                            "type": "chat:error",
                            "payload": {
                                "event": "chat:error",
                                "code": "INTERNAL_ERROR",
                                "message": "Không thể cập nhật ghi chú lúc này.",
                            },
                            "ts": int(now_utc().timestamp() * 1000),
                        }
                    )

            # Giới hạn tin chat: tối đa 500 ký tự, rate limit 20 tin/10 giây/member
            elif msg_type in ("CHAT_MESSAGE", "CHAT", "SEND_CHAT", "SEND_MESSAGE"):
                raw_msg = payload.get("message") or payload.get("content") or payload.get("text") or ""
                content = str(raw_msg).strip()
                if not content:
                    continue

                if len(content) > 500:
                    await _send(
                        {
                            "type": "ERROR",
                            "payload": {
                                "code": "MESSAGE_TOO_LONG",
                                "message": "Tin nhắn vượt quá giới hạn 500 ký tự.",
                            },
                            "ts": int(now_utc().timestamp() * 1000),
                        }
                    )
                    continue

                if not chat_message_limiter.is_allowed(str(member.id)):
                    await _send(
                        {
                            "type": "ERROR",
                            "payload": {
                                "code": "RATE_LIMIT_EXCEEDED",
                                "message": "Bạn gửi tin quá nhanh. Giới hạn 20 tin/10 giây.",
                            },
                            "ts": int(now_utc().timestamp() * 1000),
                        }
                    )
                    continue

                await ws_manager.broadcast_to_room(
                    room_id,
                    {
                        "type": "CHAT_MESSAGE",
                        "payload": {
                            "member_id": str(member.id),
                            "nickname": member.nickname,
                            "avatar_url": member.avatar_url,
                            "message": content,
                        },
                        "ts": int(now_utc().timestamp() * 1000),
                    },
                )

            # Hiện diện (CR-08): không ghi DB, vượt giới hạn hoặc sai dạng thì bỏ im lặng
            elif msg_type == "PRESENCE_UPDATE":
                if not presence_update_limiter.is_allowed(str(member.id)):
                    continue
                try:
                    presence = PresenceUpdatePayload.model_validate(payload or {})
                except ValidationError:
                    continue
                await ws_manager.broadcast_to_room(
                    room_id,
                    _presence_envelope(
                        member.id,
                        presence.focus.model_dump(mode="json") if presence.focus else None,
                    ),
                    exclude_member_id=member.id,
                )

            else:
                logger.debug(
                    "Nhận thông điệp WebSocket không xác định: %s từ member %s",
                    msg_type,
                    member.id,
                )

    except WebSocketDisconnect:
        logger.info("WebSocket client disconnected: room=%s, member=%s", room_id, member.id)
    except Exception as exc:  # noqa: BLE001
        logger.warning(
            "Lỗi kết nối WebSocket phòng %s, member %s: %s",
            room_id,
            member.id,
            exc,
        )
    finally:
        ping_task.cancel()
        await ws_manager.disconnect(room_id, member.id, websocket)
        # Kết nối cuối của member đóng → báo cả phòng bỏ tiêu điểm của họ (CR-08)
        if not ws_manager.is_member_connected(room_id, member.id):
            await ws_manager.broadcast_to_room(room_id, _presence_envelope(member.id, None))


@router.websocket("/ws/rooms/{room_id}")
async def websocket_rooms_endpoint(
    websocket: WebSocket,
    room_id: UUID,
    token: str | None = Query(default=None),
) -> None:
    """Endpoint WebSocket chuẩn theo CONTRACTS.md: /ws/rooms/{room_id}?token={member_token}."""
    await _handle_websocket_room(websocket, room_id, token)


@router.websocket("/rooms/{room_id}/ws")
async def websocket_rooms_alias_endpoint(
    websocket: WebSocket,
    room_id: UUID,
    token: str | None = Query(default=None),
) -> None:
    """Endpoint alias hỗ trợ: /rooms/{room_id}/ws?token={member_token}."""
    await _handle_websocket_room(websocket, room_id, token)


# Tự động đăng ký WebSocketBroadcastHandler vào singleton EventBus
try:
    _global_bus = get_event_bus()
    _global_manager = get_websocket_manager()
    register_websocket_broadcast_handlers(_global_bus, _global_manager)
except Exception as _e:  # noqa: BLE001
    logger.debug("Không thể khởi tạo WebSocketBroadcastHandler lúc import: %s", _e)

