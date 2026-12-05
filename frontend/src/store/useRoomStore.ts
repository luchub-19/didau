import { create } from 'zustand';
import { roomApi } from '../services/api/roomApi';
import { tokenStorage } from '../services/storage/tokenStorage';
import { useAuthStore } from './useAuthStore';
import type {
  CreateRoomRequest,
  CreateRoomResponse,
  JoinRoomRequest,
  JoinRoomResponse,
  Member,
  OriginVisibility,
  Room,
  SelfMember,
  UpdateRoomRequest,
} from '../types';
import { errorKey } from '../i18n/serverText';

interface RoomState {
  room: Room | null;
  members: Member[];
  currentMember: SelfMember | null;
  totalPlaces: number;
  isLoading: boolean;
  error: string | null;

  // Actions
  createRoom: (data: CreateRoomRequest) => Promise<CreateRoomResponse>;
  joinRoom: (data: JoinRoomRequest) => Promise<JoinRoomResponse>;
  fetchRoom: (roomId: string) => Promise<void>;
  updateRoom: (roomId: string, data: UpdateRoomRequest) => Promise<Room>;
  setRoom: (room: Partial<Room> | null) => void;
  setMembers: (members: Member[]) => void;
  addMember: (member: Member) => void;
  removeMember: (memberId: string) => void;
  setCurrentMember: (member: Member | null) => void;
  /** CR-11: đặt (lat/lng) hoặc xoá (null) vị trí xuất phát của MÌNH; trả thành viên đã cập nhật. */
  updateMyOrigin: (
    roomId: string,
    origin: { lat: number; lng: number } | null,
    visibility?: OriginVisibility,
  ) => Promise<SelfMember>;
  /** WS `MEMBER_UPDATED`: cờ "đã chia sẻ" và toạ độ hiển thị công khai (khi != HIDDEN). */
  applyMemberUpdated: (
    memberId: string,
    hasOrigin: boolean,
    publicOrigin?: {
      origin_visibility?: OriginVisibility;
      public_origin_lat?: number | null;
      public_origin_lng?: number | null;
    },
  ) => void;
  /** Rời phòng hẳn: xoá dữ liệu của mình trên server, xoá token & phòng gần đây, reset store. */
  leaveRoom: (roomId: string, roomCode?: string) => Promise<void>;
  reset: () => void;
}

export const useRoomStore = create<RoomState>((set, get) => ({
  room: null,
  members: [],
  currentMember: null,
  totalPlaces: 0,
  isLoading: false,
  error: null,

  createRoom: async (data: CreateRoomRequest) => {
    set({ isLoading: true, error: null });
    try {
      const res = await roomApi.createRoom(data);
      tokenStorage.setToken(res.member_token);
      tokenStorage.setRoomCode(res.room.code);
      tokenStorage.setRoomId(res.room.id);
      tokenStorage.addRecentRoom(
        {
          roomId: res.room.id,
          roomCode: res.room.code,
          roomTitle: res.room.title,
          memberToken: res.member_token,
        },
        useAuthStore.getState().user?.id,
      );
      set({
        room: res.room,
        currentMember: res.creator_member,
        members: [res.creator_member],
        isLoading: false,
      });
      return res;
    } catch (err: unknown) {
      const errorMsg =
        errorKey(err, 'CREATE_ROOM_FAILED');
      set({ error: errorMsg, isLoading: false });
      throw err;
    }
  },

  joinRoom: async (data: JoinRoomRequest) => {
    set({ isLoading: true, error: null });
    try {
      const res = await roomApi.joinRoom(data);
      tokenStorage.setToken(res.member_token);
      tokenStorage.setRoomCode(res.room.code);
      tokenStorage.setRoomId(res.room.id);
      tokenStorage.addRecentRoom(
        {
          roomId: res.room.id,
          roomCode: res.room.code,
          roomTitle: res.room.title,
          memberToken: res.member_token,
        },
        useAuthStore.getState().user?.id,
      );
      set({
        room: res.room,
        currentMember: res.member,
        isLoading: false,
      });
      return res;
    } catch (err: unknown) {
      const errorMsg =
        errorKey(err, 'JOIN_ROOM_FAILED');
      set({ error: errorMsg, isLoading: false });
      throw err;
    }
  },

  fetchRoom: async (roomId: string) => {
    set({ isLoading: true, error: null });
    try {
      const roomData = await roomApi.getRoom(roomId);
      let me: Member | null = null;
      try {
        me = await roomApi.getCurrentMember();
      } catch {
        // me can be null if unauthorized
      }

      if (me) {
        tokenStorage.setRoomCode(roomData.code);
        tokenStorage.setRoomId(roomData.id);
        tokenStorage.addRecentRoom(
          {
            roomId: roomData.id,
            roomCode: roomData.code,
            roomTitle: roomData.title,
            memberToken: tokenStorage.getToken(),
          },
          useAuthStore.getState().user?.id,
        );
      }

      set({
        room: roomData,
        members: roomData.members || [],
        totalPlaces: roomData.total_places || 0,
        currentMember: me,
        isLoading: false,
      });
    } catch (err: unknown) {
      const errorMsg =
        errorKey(err, 'LOAD_ROOM_FAILED');
      set({ error: errorMsg, isLoading: false });
      throw err;
    }
  },

  updateRoom: async (roomId, data) => {
    const room = await roomApi.updateRoom(roomId, data);
    set({ room });
    return room;
  },
  setRoom: (room) =>
    set((state) => ({
      room: room ? (state.room ? { ...state.room, ...room } : (room as Room)) : null,
    })),
  setMembers: (members) => set({ members }),
  addMember: (member) =>
    set((state) => {
      const exists = state.members.some((m) => m.id === member.id);
      if (exists) {
        return {
          members: state.members.map((m) => (m.id === member.id ? member : m)),
        };
      }
      return { members: [...state.members, member] };
    }),
  removeMember: (memberId) =>
    set((state) => ({
      members: state.members.filter((m) => m.id !== memberId),
    })),
  setCurrentMember: (currentMember) => set({ currentMember }),
  updateMyOrigin: async (roomId, origin, visibility) => {
    const me = await roomApi.updateMyOrigin(roomId, {
      origin_lat: origin ? origin.lat : null,
      origin_lng: origin ? origin.lng : null,
      ...(visibility ? { origin_visibility: visibility } : {}),
    });
    set((state) => ({
      currentMember: state.currentMember ? { ...state.currentMember, ...me } : me,
      members: state.members.map((m) =>
        m.id === me.id
          ? {
              ...m,
              has_origin: Boolean(me.has_origin),
              origin_visibility: me.origin_visibility ?? 'HIDDEN',
              public_origin_lat: me.public_origin_lat ?? null,
              public_origin_lng: me.public_origin_lng ?? null,
            }
          : m,
      ),
    }));
    return me;
  },
  applyMemberUpdated: (memberId, hasOrigin, publicOrigin) => {
    const visibility: OriginVisibility =
      hasOrigin && publicOrigin?.origin_visibility && publicOrigin.origin_visibility !== 'HIDDEN'
        ? publicOrigin.origin_visibility
        : 'HIDDEN';
    const pubLat = visibility === 'HIDDEN' ? null : (publicOrigin?.public_origin_lat ?? null);
    const pubLng = visibility === 'HIDDEN' ? null : (publicOrigin?.public_origin_lng ?? null);
    set((state) => ({
      members: state.members.map((m) =>
        m.id === memberId
          ? {
              ...m,
              has_origin: hasOrigin,
              origin_visibility: visibility,
              public_origin_lat: pubLat,
              public_origin_lng: pubLng,
            }
          : m,
      ),
      currentMember:
        state.currentMember && state.currentMember.id === memberId
          ? {
              ...state.currentMember,
              has_origin: hasOrigin,
              origin_visibility: visibility,
              public_origin_lat: pubLat,
              public_origin_lng: pubLng,
              // Xoá ở máy khác (cùng người) thì bỏ luôn toạ độ đang giữ
              ...(hasOrigin ? {} : { origin_lat: null, origin_lng: null }),
            }
          : state.currentMember,
    }));
  },
  leaveRoom: async (roomId, roomCode) => {
    await roomApi.leaveRoom(roomId);
    const code = roomCode ?? get().room?.code;
    tokenStorage.clearCurrentRoom(roomId, code, useAuthStore.getState().user?.id);
    set({
      room: null,
      members: [],
      currentMember: null,
      totalPlaces: 0,
      isLoading: false,
      error: null,
    });
  },
  reset: () =>
    set({
      room: null,
      members: [],
      currentMember: null,
      totalPlaces: 0,
      isLoading: false,
      error: null,
    }),
}));
