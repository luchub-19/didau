import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRoom } from '../hooks/useRoom';
import { describeApiError, errorMessageKey } from '../i18n/serverText';
import { usePlaceStore } from '../store/usePlaceStore';
import { useRoomStore } from '../store/useRoomStore';
import { useMapStore } from '../store/useMapStore';
import { useActivityStore } from '../store/useActivityStore';
import { useScheduleStore } from '../store/useScheduleStore';
import { useDiscussionStore } from '../store/useDiscussionStore';
import { useHistoryStore } from '../store/useHistoryStore';
import type { Place, SelfMember } from '../types';

import {
  Button,
  IconButton,
  EmptyState,
  Skeleton,
  ConfirmSheet,
  ArrowLeft,
  Info,
  WarningCircle,
  toast,
} from '../components/ui';

import {
  ActivityRoomLayout,
  HistoryButton,
  IdentityMenu,
  RoomShell,
  ViewersButton,
  useRoomTab,
  useWorkspaceLayout,
  type DesktopRightTab,
  type MobileActivityTab,
} from '../components/shell';
import { MapPanel, SchedulePanel } from './room';
import { PlaceForm } from '../components/places';
import { ActivitiesPanel } from '../components/activities';
import { FocusDiscussionModal, FocusDiscussionPanel } from '../components/discussion';
import { AddScheduleItemModal } from '../components/schedule';
import { JoinRoomModal } from '../components/room';
import { OriginSetting } from '../components/algo/OriginSetting';
import { hasMyOrigin } from '../room/origin';
import { flyToPlace } from '../components/map/flyToPlace';
import { useRoomPhase } from '../room/useRoomPhase';
import { hasAnyLockedActivity } from '../room/activities';
import { getMotionTier } from '../motion/useMotionTier';
import { withViewTransition } from '../motion/viewTransition';
import { duration } from '../motion/tokens';

export interface RoomPageProps {
  roomId: string;
  onGoHome: () => void;
}

export const RoomPage: React.FC<RoomPageProps> = ({ roomId, onGoHome }) => {
  const { t } = useTranslation();
  const { activeTab, setTab, openedFromGroupLink } = useRoomTab();
  // Một nguồn giai đoạn cho cả thanh đỉnh và bố cục (viewStep "xem lại" dùng chung)
  const phaseState = useRoomPhase();
  const layout = useWorkspaceLayout();

  const {
    room,
    members,
    currentMember,
    places,
    schedule,
    conflicts,
    isInitializing,
    initError,
    needsJoin,
    reload,
    ws,
  } = useRoom(roomId);
  // Bình đẳng toàn bộ thành viên trong phòng (Google Docs/Sheets style)
  const canEdit = Boolean(currentMember);

  const deletePlace = usePlaceStore((s) => s.deletePlace);
  const updatePlace = usePlaceStore((s) => s.updatePlace);
  const updateRoom = useRoomStore((s) => s.updateRoom);
  const addScheduleItem = useScheduleStore((s) => s.addItem);
  const deleteScheduleItem = useScheduleStore((s) => s.deleteItem);
  const fetchSchedule = useScheduleStore((s) => s.fetchSchedule);
  const previewAutoPlan = useScheduleStore((s) => s.previewAutoPlan);
  const applyAutoPlan = useScheduleStore((s) => s.applyAutoPlan);
  const fetchHistory = useHistoryStore((s) => s.fetchHistory);
  const recordHistory = useHistoryStore((s) => s.recordAction);

  const initActivityRoom = useActivityStore((s) => s.initForRoom);
  const activities = useActivityStore((s) => s.activities);
  const assignNewPlace = useActivityStore((s) => s.assignNewPlace);
  const lockActivity = useActivityStore((s) => s.lockActivity);
  const unlockActivity = useActivityStore((s) => s.unlockActivity);
  const deleteActivityFromStore = useActivityStore((s) => s.deleteActivity);

  // Focus Discussion (T2.1)
  const activeChatVenueId = useDiscussionStore((s) => s.activeChatVenueId);
  const isFocusZoomed = useDiscussionStore((s) => s.isZoomed);
  const focusPanelWidth = useDiscussionStore((s) => s.panelWidth);
  const setFocusPanelWidth = useDiscussionStore((s) => s.setPanelWidth);
  const initDiscussionHistory = useDiscussionStore((s) => s.initRoomHistory);
  const syncReadCursorsFromStorage = useDiscussionStore((s) => s.syncReadCursorsFromStorage);
  const handleVenueRemoved = useDiscussionStore((s) => s.handleVenueRemoved);
  const zoomTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (room) {
      initActivityRoom(room.id, places);
    }
  }, [room, places, initActivityRoom]);

  // Tai lich su tin nhan & ghi chu 1 lan duy nhat khi vao phong (Spec 2.11)
  useEffect(() => {
    if (room && currentMember) {
      void initDiscussionHistory(room.id, currentMember.id);
      void fetchHistory(room.id);
    }
  }, [room, currentMember, initDiscussionHistory, fetchHistory]);

  // Dong bo read cursor giua nhieu tab cung user bang storage event (Spec 2.10)
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key && e.key.startsWith('tripper.focus.read.v1.')) {
        syncReadCursorsFromStorage();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [syncReadCursorsFromStorage]);

  // Neu quan dang thao luan bi xoa khoi danh sach places -> dong panel an toan
  useEffect(() => {
    if (activeChatVenueId && places.length > 0 && !places.some((p) => p.id === activeChatVenueId)) {
      handleVenueRemoved(activeChatVenueId);
    }
  }, [activeChatVenueId, places, handleVenueRemoved]);

  const [isAddPlaceOpen, setIsAddPlaceOpen] = useState(false);
  const [addPlaceTargetActivityId, setAddPlaceTargetActivityId] = useState<string | null>(null);
  const [isAddScheduleOpen, setIsAddScheduleOpen] = useState(false);
  const [isJoinOpen, setIsJoinOpen] = useState(true);
  const [rightTab, setRightTab] = useState<DesktopRightTab>('map');
  const [mobileTab, setMobileTab] = useState<MobileActivityTab>('activities');

  // Cho phép người dùng từ chối chia sẻ vị trí để vẫn vào phòng vote (sẽ bị loại khỏi OMP hoà phiếu)
  const originSkipStorageKey =
    room && currentMember ? `tripper.origin.skipped.${room.id}.${currentMember.id}` : null;
  const [originSkipped, setOriginSkipped] = useState(false);

  useEffect(() => {
    if (!originSkipStorageKey) {
      setOriginSkipped(false);
      return;
    }
    try {
      setOriginSkipped(window.sessionStorage.getItem(originSkipStorageKey) === '1');
    } catch {
      setOriginSkipped(false);
    }
  }, [originSkipStorageKey]);

  const handleSkipOrigin = () => {
    if (originSkipStorageKey) {
      try {
        window.sessionStorage.setItem(originSkipStorageKey, '1');
      } catch {
        // Ignore storage errors
      }
    }
    setOriginSkipped(true);
    toast.info(t('algo.origin.skippedToast'));
  };

  // Quản lý xác nhận xoá quán qua ConfirmSheet (DESIGN §5)
  const [placeToDelete, setPlaceToDelete] = useState<string | null>(null);
  const [isDeletingPlace, setIsDeletingPlace] = useState(false);

  // Chọn quán từ danh sách: chuyển về tab Bản đồ, sáng ghim trên bản đồ và bay tới
  const handleViewOnMap = (p: Place) => {
    setRightTab('map');
    if (layout === 'mobile') setMobileTab('map');
    withViewTransition(() => useMapStore.getState().selectPlace(p.id));
    const tier = getMotionTier();
    flyToPlace(p, {
      zoom: 16,
      pitch: 0,
      bearingDelta: 0,
      durationMs: tier === 'static' ? 0 : duration('fly'),
      offsetY: layout === 'mobile' ? -80 : 0,
    });
  };

  const handleSwitchToMap = () => {
    setTab('map');
    setRightTab('map');
    if (layout === 'mobile') setMobileTab('map');
    setIsAddPlaceOpen(false);
  };

  // T4.2: "Ghim trên bản đồ" trong form thêm quán — chỉ đổi tab cho bản đồ hiện, form vẫn giữ (ẩn trong lúc ghim)
  const handleRevealMap = () => {
    setTab('map');
    setRightTab('map');
    if (layout === 'mobile') setMobileTab('map');
  };

  const handleOpenAddModal = (targetActivityId: string | null = null) => {
    setAddPlaceTargetActivityId(targetActivityId);
    setIsAddPlaceOpen(true);
  };

  const lockedCount = useMemo(
    () => activities.filter((a) => Boolean(a.lockedPlaceId && a.placeIds.includes(a.lockedPlaceId))).length,
    [activities],
  );
  const calendarUnlocked = hasAnyLockedActivity(activities) || schedule.length > 0;

  const ensurePlaceScheduled = async (placeId: string, baseStartOffsetIdx: number) => {
    if (schedule.some((item) => item.place_id === placeId)) return;
    const roomStart = room?.start_minute ?? 1020;
    const latestEnd = schedule.reduce((m, s) => Math.max(m, s.end_minute), roomStart);
    const startMin = Math.min(1379, latestEnd + baseStartOffsetIdx * 75);
    const endMin = Math.min(1439, startMin + 60);
    try {
      await addScheduleItem(roomId, {
        place_id: placeId,
        day_offset: 0,
        start_minute: startMin,
        end_minute: endMin,
      });
    } catch {
      // Bỏ qua nếu server từ chối hoặc đang ở chế độ chưa có lịch
    }
  };

  const handleLockActivityPlace = async (activityId: string, placeId: string) => {
    lockActivity(activityId, placeId);
    try {
      await updatePlace(roomId, placeId, { status: 'ACCEPTED' });
    } catch {
      // Giữ trạng thái chốt linh hoạt phía hoạt động
    }
    await ensurePlaceScheduled(placeId, 0);
  };

  const handleUnlockActivity = async (activityId: string) => {
    const target = activities.find((a) => a.id === activityId);
    const prevLockedId = target?.lockedPlaceId ?? null;
    unlockActivity(activityId);
    if (prevLockedId) {
      try {
        await updatePlace(roomId, prevLockedId, { status: 'VOTING' });
      } catch {
        // Bỏ qua lỗi mạng khi mở lại vote
      }
      const toRemove = useScheduleStore
        .getState()
        .items.filter((item) => item.place_id === prevLockedId);
      for (const item of toRemove) {
        try {
          await deleteScheduleItem(roomId, item.id);
        } catch {
          // Bỏ qua nếu backend đã tự xoá và đồng bộ qua WS
        }
      }
    }
  };

  const handleLockActivityChain = async (assignments: { activityId: string; placeId: string }[]) => {
    for (let i = 0; i < assignments.length; i += 1) {
      const { activityId, placeId } = assignments[i];
      lockActivity(activityId, placeId);
      try {
        await updatePlace(roomId, placeId, { status: 'ACCEPTED' });
      } catch {
        // Tiếp tục chốt các chặng còn lại
      }
      await ensurePlaceScheduled(placeId, i);
    }
  };

  const handleOriginChange = async (lat: number, lng: number) => {
    try {
      await updateRoom(roomId, { origin_lat: lat, origin_lng: lng });
      toast.success(t('room.originChangeSuccess'));
    } catch (err: unknown) {
      const key = errorMessageKey(err);
      toast.error(key === 'errors.generic.unknown' ? t('room.originChangeError') : describeApiError(err, t));
    }
  };

  const syncAndAutoReplanAfterDelete = async (deletedPlaceIds: string[]) => {
    const deletedSet = new Set(deletedPlaceIds);
    // Remove any schedule items for deleted places if backend cascade hasn't synced yet
    const lingering = useScheduleStore
      .getState()
      .items.filter((it) => deletedSet.has(it.place_id));
    for (const item of lingering) {
      try {
        await deleteScheduleItem(roomId, item.id);
      } catch {
        useScheduleStore.getState().removeItem(item.id);
      }
    }
    try {
      await fetchSchedule(roomId);
    } catch {
      // Ignore fetch errors
    }
    const remainingItems = useScheduleStore.getState().items;
    if (canEdit && remainingItems.length > 0) {
      try {
        const preview = await previewAutoPlan(roomId);
        if (preview.slots.length > 0) {
          await applyAutoPlan(roomId, {
            plan_hash: preview.plan_hash,
            slots: preview.slots,
          });
        }
      } catch {
        // Fallback: keep the cleaned schedule without crashing
      }
    }
  };

  const handleDeleteActivity = async (activityId: string, placeIds: string[]) => {
    const targetActivity = activities.find((a) => a.id === activityId);
    const uniquePlaceIds = Array.from(new Set(placeIds));
    const beforeSchedule = useScheduleStore.getState().items.map((it) => ({
      place_id: it.place_id,
      day_offset: it.day_offset ?? 0,
      start_minute: it.start_minute,
      end_minute: it.end_minute,
      order_index: it.order_index,
      note: it.note ?? null,
    }));
    const beforeActivities = useActivityStore.getState().activities.map((a) => ({
      ...a,
      placeIds: [...a.placeIds],
    }));

    try {
      for (const pid of uniquePlaceIds) {
        try {
          await deletePlace(roomId, pid);
        } catch {
          // Continue deleting remaining places even if one was already removed
        }
      }
      deleteActivityFromStore(activityId);
      await syncAndAutoReplanAfterDelete(uniquePlaceIds);

      if (currentMember) {
        const actTitle =
          targetActivity?.customTitle?.trim() ||
          (targetActivity?.presetKey
            ? t(`workspace.activities.presets.${targetActivity.presetKey}`)
            : t('workspace.activities.deleteActivity'));
        void recordHistory(roomId, {
          actionType: 'place_deleted',
          summary: t('history.entries.placeDeleted', { name: actTitle }),
          details: {
            activityId,
            placeIds: uniquePlaceIds,
            before_snapshot: {
              schedule_items: beforeSchedule,
              activities: beforeActivities,
            },
          },
          actorNickname: currentMember.nickname,
          actorAvatarUrl: currentMember.avatar_url,
          memberId: currentMember.id,
        });
      }
      toast.success(t('room.deletePlaceSuccess'));
    } catch (err: unknown) {
      toast.error(describeApiError(err, t, 'DELETE_PLACE_FAILED'));
    }
  };

  const handleRequestDeletePlace = (placeId: string) => {
    setPlaceToDelete(placeId);
  };

  const handleConfirmDeletePlace = async () => {
    if (!placeToDelete) return;
    const targetPlace = places.find((p) => p.id === placeToDelete);
    const beforeSchedule = useScheduleStore.getState().items.map((it) => ({
      place_id: it.place_id,
      day_offset: it.day_offset ?? 0,
      start_minute: it.start_minute,
      end_minute: it.end_minute,
      order_index: it.order_index,
      note: it.note ?? null,
    }));
    const beforeActivities = useActivityStore.getState().activities.map((a) => ({
      ...a,
      placeIds: [...a.placeIds],
    }));
    setIsDeletingPlace(true);
    try {
      await deletePlace(roomId, placeToDelete);
      await syncAndAutoReplanAfterDelete([placeToDelete]);
      if (currentMember) {
        void recordHistory(roomId, {
          actionType: 'place_deleted',
          summary: t('history.entries.placeDeleted', {
            name: targetPlace?.name ?? placeToDelete,
          }),
          details: {
            placeId: placeToDelete,
            placeName: targetPlace?.name ?? null,
            before_snapshot: {
              restore_place: targetPlace
                ? {
                    id: targetPlace.id,
                    name: targetPlace.name,
                    address: targetPlace.address ?? null,
                    latitude: targetPlace.latitude ?? null,
                    longitude: targetPlace.longitude ?? null,
                    category: targetPlace.category,
                    status: targetPlace.status,
                    url: targetPlace.url ?? null,
                    notes: targetPlace.notes ?? null,
                    estimated_cost: targetPlace.estimated_cost ?? 0,
                    open_minute: targetPlace.open_minute ?? null,
                    close_minute: targetPlace.close_minute ?? null,
                    source: targetPlace.source ?? 'MANUAL',
                    external_id: targetPlace.external_id ?? null,
                    submitted_by_id: targetPlace.submitted_by_id ?? currentMember.id,
                  }
                : null,
              schedule_items: beforeSchedule,
              activities: beforeActivities,
            },
          },
          actorNickname: currentMember.nickname,
          actorAvatarUrl: currentMember.avatar_url,
          memberId: currentMember.id,
        });
      }
      toast.success(t('room.deletePlaceSuccess'));
      setPlaceToDelete(null);
    } catch (err: unknown) {
      toast.error(describeApiError(err, t, 'DELETE_PLACE_FAILED'));
    } finally {
      setIsDeletingPlace(false);
    }
  };

  // Màn hình đang tải phòng bằng Skeleton (DESIGN §7)
  if (isInitializing) {
    return (
      <div className="min-h-dvh bg-bg flex flex-col">
        {/* Khung thanh trên skeleton */}
        <header className="bg-surface border-b border-line h-14 px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-surface-2 animate-pulse" />
            <div className="h-5 w-32 bg-surface-2 animate-pulse rounded" />
            <div className="h-5 w-16 bg-surface-2 animate-pulse rounded-field" />
          </div>
          <div className="flex items-center gap-2">
            <div className="h-6 w-16 rounded-full bg-surface-2 animate-pulse" />
            <div className="w-10 h-10 rounded-full bg-surface-2 animate-pulse" />
          </div>
        </header>

        {/* Nội dung skeleton */}
        <main className="flex-1 w-full px-4 py-6 space-y-4">
          <div className="h-10 w-full max-w-md bg-surface-2 animate-pulse rounded-card" />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 pt-2">
            <Skeleton.PlaceCard />
            <Skeleton.PlaceCard />
            <Skeleton.PlaceCard />
          </div>
          <p className="text-caption text-ink-3 text-center pt-2">
            {t('room.loading')}
          </p>
        </main>
      </div>
    );
  }

  // Màn hình chưa tham gia phòng bằng EmptyState
  if (needsJoin) {
    const codeFromLink =
      typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search).get('code') ?? ''
        : '';

    return (
      <div className="min-h-dvh bg-bg flex flex-col">
        <header className="bg-surface border-b border-line h-14 px-4 flex items-center">
          <IconButton
            icon={<ArrowLeft size={20} />}
            aria-label={t('common.back')}
            onClick={onGoHome}
          />
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <EmptyState
            icon={<Info size={28} className="text-accent-text" />}
            title={t('room.notJoined.title')}
            description={t('room.notJoined.desc')}
            action={
              <div className="flex gap-3">
                <Button variant="secondary" onClick={onGoHome}>
                  {t('common.back')}
                </Button>
                <Button variant="primary" onClick={() => setIsJoinOpen(true)}>
                  {t('room.notJoined.enterCode')}
                </Button>
              </div>
            }
          />
        </main>

        <JoinRoomModal
          isOpen={isJoinOpen}
          onClose={() => setIsJoinOpen(false)}
          onSuccess={(joinedRoomId) => {
            // T5.4: đúng phòng đang mở ⇒ tải lại dữ liệu tại chỗ (không reload trang); mã phòng khác ⇒ chuyển trang
            if (joinedRoomId === roomId) {
              // Bỏ ?code= (đã vào rồi), giữ các tham số khác như ?tab=, ?place=
              const url = new URL(window.location.href);
              url.searchParams.delete('code');
              window.history.replaceState(null, '', url.pathname + url.search + url.hash);
              reload();
            } else {
              window.location.assign(`/rooms/${joinedRoomId}`);
            }
          }}
          initialCode={codeFromLink}
        />
      </div>
    );
  }

  // Màn hình lỗi tải phòng bằng EmptyState
  if (initError || !room) {
    return (
      <div className="min-h-dvh bg-bg flex flex-col">
        <header className="bg-surface border-b border-line h-14 px-4 flex items-center">
          <IconButton
            icon={<ArrowLeft size={20} />}
            aria-label={t('common.back')}
            onClick={onGoHome}
          />
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <EmptyState
            icon={<WarningCircle size={28} className="text-danger" />}
            title={t('room.error.title')}
            description={initError || t('room.error.defaultDesc')}
            action={
              <div className="flex gap-3">
                <Button variant="secondary" onClick={onGoHome}>
                  {t('common.back')}
                </Button>
                <Button variant="primary" onClick={() => window.location.reload()}>
                  {t('common.retry')}
                </Button>
              </div>
            }
          />
        </main>
      </div>
    );
  }

  return (
    <RoomShell
      room={room}
      isConnected={ws.isConnected}
      activeTab={activeTab}
      onTabChange={setTab}
      onGoHome={onGoHome}
      phase={phaseState}
      hasConflicts={conflicts.length > 0}
      hideStepper
      hideBottomBar
      topBarViewers={
        <ViewersButton members={members} currentMember={currentMember} isConnected={ws.isConnected} />
      }
      topBarHistory={<HistoryButton roomId={room.id} />}
      topBarIdentity={
        <IdentityMenu
          room={room}
          members={members}
          currentMember={currentMember}
          isHost={canEdit}
          isConnected={ws.isConnected}
          placesCount={places.length}
          scheduleCount={schedule.length}
          defaultOpen={openedFromGroupLink}
          onRevealMap={handleRevealMap}
        />
      }
    >
      {/* CR-18: hỏi nơi xuất phát khi vào phòng; cho phép chọn không chia sẻ để vào vote (loại khỏi OMP) */}
      <OriginSetting
        room={room}
        isOpen={currentMember != null && !hasMyOrigin(currentMember) && !originSkipped}
        onClose={() => {}}
        onSkip={handleSkipOrigin}
        onRevealMap={handleRevealMap}
        required
      />
      {/* Bo cuc linh hoat 2 cot <-> 3 cot khi mo Focus Discussion (T2.1) */}
      <ActivityRoomLayout
        activitiesCount={activities.length}
        lockedCount={lockedCount}
        scheduleCount={schedule.length}
        hasConflicts={conflicts.length > 0}
        calendarUnlocked={calendarUnlocked}
        rightTab={rightTab}
        onRightTabChange={setRightTab}
        mobileTab={mobileTab}
        onMobileTabChange={setMobileTab}
        focusOpen={Boolean(activeChatVenueId)}
        isFocusZoomed={isFocusZoomed}
        focusPanelWidth={focusPanelWidth}
        onFocusPanelWidthChange={setFocusPanelWidth}
        focusPanel={
          activeChatVenueId ? (
            <FocusDiscussionPanel
              roomId={roomId}
              places={places}
              members={members}
              currentMemberId={currentMember?.id}
              isConnected={ws.isConnected}
              onSendMessage={ws.sendChatMessage}
              zoomTriggerRef={zoomTriggerRef}
            />
          ) : null
        }
        activities={
          <ActivitiesPanel
            roomId={roomId}
            room={room}
            places={places}
            members={members as SelfMember[]}
            currentMemberId={currentMember?.id}
            isHost={canEdit}
            onOriginChange={handleOriginChange}
            onOpenAddModal={handleOpenAddModal}
            onDeletePlace={handleRequestDeletePlace}
            onDeleteActivity={handleDeleteActivity}
            onViewOnMap={handleViewOnMap}
            onSwitchToMap={handleSwitchToMap}
            onLockPlace={handleLockActivityPlace}
            onUnlockActivity={handleUnlockActivity}
            onLockChain={handleLockActivityChain}
          />
        }
        map={
          <MapPanel
            room={room}
            places={places}
            isHost={canEdit}
            isVotingDisabled={false}
            onOriginChange={handleOriginChange}
            showSearch
          />
        }
        calendar={
          <SchedulePanel
            roomId={roomId}
            room={room}
            items={schedule}
            places={places}
            members={members}
            isHost={canEdit}
            onOpenAddModal={() => setIsAddScheduleOpen(true)}
          />
        }
      />

      {/* Modals & Sheets tương tác */}
      <PlaceForm
        isOpen={isAddPlaceOpen}
        onClose={() => {
          setIsAddPlaceOpen(false);
          setAddPlaceTargetActivityId(null);
        }}
        roomId={roomId}
        onSwitchToMap={handleSwitchToMap}
        onRevealMap={handleRevealMap}
        initialActivityId={addPlaceTargetActivityId}
        onPlaceCreated={(created, targetId) => assignNewPlace(created, targetId)}
      />

      <AddScheduleItemModal
        isOpen={isAddScheduleOpen}
        onClose={() => setIsAddScheduleOpen(false)}
        roomId={roomId}
        places={places}
        room={room}
      />

      <ConfirmSheet
        isOpen={Boolean(placeToDelete)}
        onClose={() => setPlaceToDelete(null)}
        onConfirm={handleConfirmDeletePlace}
        title={t('room.deletePlaceTitle')}
        description={t('room.deletePlaceConfirm')}
        confirmLabel={t('room.deletePlaceAction')}
        loading={isDeletingPlace}
      />

      <FocusDiscussionModal
        roomId={roomId}
        places={places}
        members={members}
        currentMemberId={currentMember?.id}
        isConnected={ws.isConnected}
        onSendMessage={ws.sendChatMessage}
        zoomTriggerRef={zoomTriggerRef}
      />
    </RoomShell>
  );
};
