import { useEffect, useRef, useState, useCallback } from 'react';
import { tokenStorage } from '../services/storage/tokenStorage';
import { WebSocketClient } from '../services/websocket/wsClient';
import { createStateVersionGate } from '../services/websocket/stateVersion';
import type { WsConnectionStatus } from '../services/websocket/wsTypes';
import { useConflictStore } from '../store/useConflictStore';
import { usePlaceStore } from '../store/usePlaceStore';
import { useRoomStore } from '../store/useRoomStore';
import { useScheduleStore } from '../store/useScheduleStore';
import { useDecisionStore } from '../store/useDecisionStore';
import { usePresenceStore } from '../store/usePresenceStore';
import { useAlgoStore } from '../store/useAlgoStore';
import { useDiscussionStore } from '../store/useDiscussionStore';
import { useHistoryStore } from '../store/useHistoryStore';
import { attachPresenceTransport, receivePresence, receiveVote, startPresence } from '../stage/presence/channel';
import type {
  ChatErrorPayload,
  ChatNewPayload,
  ChatSendPayload,
  ConflictsUpdatedPayload,
  DecisionProgressPayload,
  DecisionResolvedPayload,
  DecisionStartedPayload,
  GroupCenterUpdatedPayload,
  HistoryAddedPayload,
  MemberUpdatedPayload,
  NoteUpdatedPayload,
  SelfMember,
  MemberJoinedPayload,
  MemberLeftPayload,
  PlaceAddedPayload,
  PresenceUpdatedPayload,
  PriorityUpdatedPayload,
  PlaceDeletedPayload,
  PlaceUpdatedPayload,
  RoomStateSyncPayload,
  RoomUpdatedPayload,
  ScheduleUpdatedPayload,
  VoteUpdatedPayload,
  VotingResolvedPayload,
} from '../types';
import { WS_BASE } from '../config';

export function getWsUrl(roomId: string, token: string): string {
  return `${WS_BASE}/ws/rooms/${roomId}?token=${encodeURIComponent(token)}`;
}

/**
 * `session` (T5.4): tăng sau khi vừa vào phòng (có token mới) để mở lại socket bằng token đó mà không tải lại trang.
 */
export function useWebSocket(roomId?: string, session = 0) {
  const isMockMode = import.meta.env.VITE_ENABLE_MOCK === 'true';
  const clientRef = useRef<WebSocketClient | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<WsConnectionStatus>(
    isMockMode ? 'OPEN' : 'CLOSED',
  );
  const [isTypingMember, setIsTypingMember] = useState<{ nickname: string; isTyping: boolean } | null>(null);

  // Store actions
  const addMember = useRoomStore((s) => s.addMember);
  const removeMember = useRoomStore((s) => s.removeMember);
  const setRoom = useRoomStore((s) => s.setRoom);
  const setMembers = useRoomStore((s) => s.setMembers);

  const upsertPlace = usePlaceStore((s) => s.upsertPlace);
  const removePlace = usePlaceStore((s) => s.removePlace);
  const updatePlaceVote = usePlaceStore((s) => s.updatePlaceVote);
  const setPlaces = usePlaceStore((s) => s.setPlaces);

  const setScheduleItems = useScheduleStore((s) => s.setItems);
  const setConflicts = useConflictStore((s) => s.setConflicts);

  useEffect(() => {
    if (!roomId) return;

    // Chế độ Mock (VITE_ENABLE_MOCK=true) không có server WebSocket chạy nền → coi như đang kết nối để tránh banner mất kết nối lặp vô hạn
    if (isMockMode) {
      setConnectionStatus('OPEN');
      return;
    }

    const token = tokenStorage.getToken();
    if (!token) return;

    const wsUrl = getWsUrl(roomId, token);
    const client = new WebSocketClient(wsUrl);
    clientRef.current = client;
    const stopPresence = startPresence();

    // Luật state_version (CR-13): bỏ tin cũ, nhảy cóc thì xin đồng bộ lại. Số gốc đặt lại ở mỗi lần mở socket.
    const versionGate = createStateVersionGate(() => client.send('SUBSCRIBE_ROOM', { room_id: roomId }));
    client.setGate(versionGate.gate);
    let detachPresence: (() => void) | null = null;

    // Listen to status changes
    const unsubStatus = client.onStatusChange((status) => {
      setConnectionStatus(status);
      // Server chỉ gửi ROOM_STATE_SYNC khi nhận SUBSCRIBE_ROOM: xin đồng bộ mỗi lần (re)connect
      if (status === 'OPEN') {
        versionGate.reset();
        client.send('SUBSCRIBE_ROOM', { room_id: roomId });
        // Hiện diện (CR-08): gắn bộ gửi theo từng lần mở socket, gửi lại tiêu điểm sau khi kết nối lại
        detachPresence?.();
        detachPresence = attachPresenceTransport((focus) => client.send('PRESENCE_UPDATE', { focus }));
      } else if (status === 'CLOSED') {
        detachPresence?.();
        detachPresence = null;
      }
    });

    // Subscriptions to domain events
    const unsubRoomSync = client.on<RoomStateSyncPayload>('ROOM_STATE_SYNC', (payload) => {
      if (payload.room) setRoom(payload.room);
      if (payload.members) setMembers(payload.members);
      if (payload.places) setPlaces(payload.places);
      if (payload.schedule) setScheduleItems(payload.schedule);
      if (payload.conflicts) setConflicts(payload.conflicts);
      // CR-11: mục của chính mình trong đồng bộ có toạ độ xuất phát riêng (người khác chỉ có `has_origin`)
      const me = useRoomStore.getState().currentMember;
      const mine = me ? (payload.members?.find((m) => m.id === me.id) as SelfMember | undefined) : undefined;
      if (me && mine) useRoomStore.getState().setCurrentMember({ ...me, ...mine });
      void useAlgoStore.getState().fetchGroupCenter(roomId);
    });

    const unsubRoomUpdated = client.on<RoomUpdatedPayload>('ROOM_UPDATED', (payload) => {
      if (payload.room) setRoom(payload.room);
    });

    const unsubMemberJoined = client.on<MemberJoinedPayload>('MEMBER_JOINED', (payload) => {
      if (payload.member) addMember(payload.member);
    });

    const unsubMemberUpdated = client.on<MemberUpdatedPayload>('MEMBER_UPDATED', (payload) => {
      if (payload.member_id) useRoomStore.getState().applyMemberUpdated(payload.member_id, payload.has_origin);
    });

    const unsubGroupCenter = client.on<GroupCenterUpdatedPayload>('GROUP_CENTER_UPDATED', (payload) => {
      useAlgoStore.getState().applyGroupCenterUpdate(roomId, payload);
    });

    const unsubMemberLeft = client.on<MemberLeftPayload>('MEMBER_LEFT', (payload) => {
      if (payload.member_id) {
        removeMember(payload.member_id);
        usePresenceStore.getState().remove(payload.member_id);
      }
    });

    const unsubPresence = client.on<PresenceUpdatedPayload>('PRESENCE_UPDATED', (payload) => {
      receivePresence(payload);
    });

    const unsubPlaceAdded = client.on<PlaceAddedPayload>('PLACE_ADDED', (payload) => {
      if (payload.place) {
        upsertPlace(payload.place);
        useDecisionStore.getState().fetchHints(roomId);
      }
    });

    const unsubPlaceUpdated = client.on<PlaceUpdatedPayload>('PLACE_UPDATED', (payload) => {
      if (payload.place) {
        upsertPlace(payload.place);
        useDecisionStore.getState().fetchHints(roomId);
      }
    });

    const unsubPlaceDeleted = client.on<PlaceDeletedPayload>('PLACE_DELETED', (payload) => {
      if (payload.place_id) {
        removePlace(payload.place_id);
        useDiscussionStore.getState().handleVenueRemoved(payload.place_id);
        useDecisionStore.getState().fetchHints(roomId);
      }
    });

    const unsubVoteUpdated = client.on<VoteUpdatedPayload>('VOTE_UPDATED', (payload) => {
      if (payload.place_id) {
        updatePlaceVote(
          payload.place_id,
          payload.upvotes,
          payload.downvotes,
          payload.score,
          payload.current_user_vote,
        );
        receiveVote(payload.place_id, payload.voter_id);
        useDecisionStore.getState().fetchHints(roomId);
      }
    });

    // ALGO-04 (T-90): thứ tự + nhãn ưu tiên của server; FE không tự sắp lại
    const unsubPriority = client.on<PriorityUpdatedPayload>('PRIORITY_UPDATED', (payload) => {
      if (Array.isArray(payload.items)) usePlaceStore.getState().applyPriorities(payload.items);
    });

    const unsubVotingResolved = client.on<VotingResolvedPayload>('VOTING_RESOLVED', (payload) => {
      if (payload.accepted_place_ids) {
        const acceptedSet = new Set(payload.accepted_place_ids);
        const currentPlaces = usePlaceStore.getState().places;
        currentPlaces.forEach((p) => {
          if (acceptedSet.has(p.id)) {
            upsertPlace({ ...p, status: 'ACCEPTED' });
          }
        });
      }
      const currentRoom = useRoomStore.getState().room;
      if (currentRoom) {
        setRoom({
          ...currentRoom,
          status: 'FINALIZED',
          tie_break_strategy: payload.strategy ?? 'GROUP_DECISION',
        });
      }
    });

    const unsubScheduleUpdated = client.on<ScheduleUpdatedPayload>('SCHEDULE_UPDATED', (payload) => {
      if (payload.items) setScheduleItems(payload.items);
    });

    const unsubConflictsUpdated = client.on<ConflictsUpdatedPayload>('CONFLICTS_UPDATED', (payload) => {
      if (payload.conflicts) setConflicts(payload.conflicts);
    });

    const unsubHistoryAdded = client.on<HistoryAddedPayload>('HISTORY_ADDED', (payload) => {
      if (payload.entry) {
        useHistoryStore.getState().receiveRealtimeEntry(payload.entry);
      }
    });

    const unsubTyping = client.on<{ is_typing: boolean; nickname: string }>('TYPING_PLACE', (payload) => {
      setIsTypingMember({ nickname: payload.nickname, isTyping: payload.is_typing });
      if (payload.is_typing) {
        setTimeout(() => setIsTypingMember(null), 3000);
      }
    });

    const unsubDecisionStarted = client.on<DecisionStartedPayload>('DECISION_STARTED', (payload) => {
      useDecisionStore.getState().handleDecisionStarted(payload);
    });

    const unsubDecisionProgress = client.on<DecisionProgressPayload>('DECISION_PROGRESS', (payload) => {
      useDecisionStore.getState().handleDecisionProgress(payload);
    });

    const unsubDecisionResolved = client.on<DecisionResolvedPayload>('DECISION_RESOLVED', (payload) => {
      useDecisionStore.getState().handleDecisionResolved(payload);
      if (payload.result_place_id && payload.status === 'RESOLVED') {
        const currentPlaces = usePlaceStore.getState().places;
        const target = currentPlaces.find((p) => p.id === payload.result_place_id);
        if (target) {
          upsertPlace({ ...target, status: 'ACCEPTED' });
        }
      }
    });

    // Focus Discussion (T2.1): subscribe 1 lan tren room socket dung chung
    const unsubChatNew = client.on<ChatNewPayload>('chat:new', (payload) => {
      if (payload && payload.id && payload.targetId) {
        useDiscussionStore.getState().receiveChatMessage(payload);
      }
    });

    const unsubNoteUpdated = client.on<NoteUpdatedPayload>('note:updated', (payload) => {
      if (payload && payload.targetId) {
        useDiscussionStore.getState().receiveNoteUpdated(payload);
      }
    });

    const unsubChatError = client.on<ChatErrorPayload>('chat:error', (payload) => {
      if (payload && payload.code) {
        useDiscussionStore.getState().handleChatError(payload);
      }
    });

    client.connect();

    return () => {
      unsubStatus();
      unsubRoomSync();
      unsubRoomUpdated();
      unsubMemberJoined();
      unsubMemberUpdated();
      unsubGroupCenter();
      unsubMemberLeft();
      unsubPresence();
      unsubPlaceAdded();
      unsubPlaceUpdated();
      unsubPlaceDeleted();
      unsubVoteUpdated();
      unsubVotingResolved();
      unsubPriority();
      unsubScheduleUpdated();
      unsubConflictsUpdated();
      unsubHistoryAdded();
      unsubTyping();
      unsubDecisionStarted();
      unsubDecisionProgress();
      unsubDecisionResolved();
      unsubChatNew();
      unsubNoteUpdated();
      unsubChatError();
      detachPresence?.();
      stopPresence();
      client.disconnect();
      clientRef.current = null;
      useAlgoStore.getState().reset();
    };
  }, [
    isMockMode,
    roomId,
    session,
    setRoom,
    setMembers,
    addMember,
    removeMember,
    upsertPlace,
    removePlace,
    updatePlaceVote,
    setPlaces,
    setScheduleItems,
    setConflicts,
  ]);

  const sendTyping = useCallback((isTyping: boolean, nickname: string) => {
    clientRef.current?.send('TYPING_PLACE', { is_typing: isTyping, nickname });
  }, []);

  const subscribeRoom = useCallback((targetRoomId: string) => {
    clientRef.current?.send('SUBSCRIBE_ROOM', { room_id: targetRoomId });
  }, []);

  const ping = useCallback(() => {
    clientRef.current?.send('PING', {});
  }, []);

  const sendChatMessage = useCallback(
    (payload: ChatSendPayload): boolean => {
      if (isMockMode) {
        const me = useRoomStore.getState().currentMember;
        const currentRoomId = roomId ?? '';
        useDiscussionStore.getState().receiveChatMessage({
          id: `mock-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          roomId: currentRoomId,
          targetId: payload.targetId,
          senderId: me?.id ?? 'mock-user',
          senderName: me?.nickname ?? 'You',
          tag: payload.tag ?? null,
          content: payload.content.trim(),
          createdAt: new Date().toISOString(),
          clientMessageId: payload.clientMessageId,
        });
        return true;
      }
      if (!clientRef.current) return false;
      clientRef.current.send('chat:send', payload);
      return true;
    },
    [isMockMode, roomId],
  );

  return {
    connectionStatus,
    isConnected: connectionStatus === 'OPEN',
    isTypingMember,
    sendTyping,
    subscribeRoom,
    ping,
    sendChatMessage,
  };
}
