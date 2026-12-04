import { tokenStorage } from '../services/storage/tokenStorage';

const ROOM_CODE_PATTERN = /^[a-z0-9]{6}$/i;

export interface RoomRoute {
  roomId: string | null;
  code: string;
}

export function isRoomCode(value: string): boolean {
  return ROOM_CODE_PATTERN.test(value);
}

export function buildRoomPath(roomId: string, code?: string | null): string {
  return `/rooms/${code && isRoomCode(code) ? code.toUpperCase() : roomId}`;
}

export function parseRoomRoute(pathname: string, search = ''): RoomRoute | null {
  const match = pathname.match(/^\/rooms?\/([a-z0-9_-]+)\/?$/i);
  if (!match) return null;

  const segment = match[1];
  if (isRoomCode(segment)) {
    return { roomId: null, code: segment.toUpperCase() };
  }

  return { roomId: segment, code: new URLSearchParams(search).get('code') ?? '' };
}

export function findSavedRoomSession(code: string, userId?: string) {
  const activeToken = tokenStorage.getToken();
  const activeRoomId = tokenStorage.getRoomId();
  if (activeToken && activeRoomId && tokenStorage.getRoomCode()?.toUpperCase() === code) {
    return { roomId: activeRoomId, memberToken: activeToken };
  }

  return tokenStorage.getRecentRooms(userId).find(
    (entry) => entry.roomCode.toUpperCase() === code && entry.roomId && entry.memberToken,
  );
}
