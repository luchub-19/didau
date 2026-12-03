import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlaceStore } from '../../store/usePlaceStore';
import { useActivityStore } from '../../store/useActivityStore';
import { useRoomStore } from '../../store/useRoomStore';
import { usePinPickStore } from '../../store/usePinPickStore';
import { formatCoords, type PlaceLocation } from '../../room/placeLocation';
import { LocationField } from './LocationField';
import { ActivityTargetPicker } from '../activities/ActivityTargetPicker';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { MapTrifold } from '../ui/Icon';
import { toast } from '../ui/toastStore';
import { useRoomTab } from '../shell/useRoomTab';
import { describeApiError } from '../../i18n/serverText';
import type { Place } from '../../types';

export interface PlaceFormProps {
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  onSwitchToMap?: () => void;
  initialActivityId?: string | null;
  onPlaceCreated?: (place: Place, targetActivityId: string | null) => void;
  /** Hiện bản đồ phòng (đổi tab) mà KHÔNG đóng form — dùng cho "Ghim trên bản đồ" (T4.2). */
  onRevealMap?: () => void;
}

function derivePlaceName(location: PlaceLocation, fallbackPrefix: string): string {
  const addr = location.address?.trim();
  if (addr) {
    const firstPart = addr.split(',')[0]?.trim();
    if (firstPart && firstPart.length >= 2) return firstPart.slice(0, 120);
    return addr.slice(0, 120);
  }
  return `${fallbackPrefix} (${formatCoords(location.lat, location.lng)})`;
}

export const PlaceForm: React.FC<PlaceFormProps> = ({
  isOpen,
  onClose,
  roomId,
  onSwitchToMap,
  initialActivityId = null,
  onPlaceCreated,
  onRevealMap,
}) => {
  const { t } = useTranslation();
  const { setTab } = useRoomTab();
  const addPlace = usePlaceStore((s) => s.addPlace);
  const isLoading = usePlaceStore((s) => s.isLoading);
  const hasLockedActivity = Boolean(initialActivityId);

  const [targetActivityId, setTargetActivityId] = useState<string>(() => initialActivityId ?? '');
  const [activityError, setActivityError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Vị trí bắt buộc (tìm theo địa chỉ hoặc ghim trên bản đồ)
  const city = useRoomStore((s) => s.room?.city);
  const [location, setLocation] = useState<PlaceLocation | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const pinActive = usePinPickStore((s) => s.active);
  const pinOwner = usePinPickStore((s) => s.owner);
  const picking = pinActive && pinOwner === 'place';
  const pinResult = usePinPickStore((s) => s.result);

  useEffect(() => {
    if (isOpen) {
      setTargetActivityId(initialActivityId ?? '');
      setActivityError(null);
    }
  }, [isOpen, initialActivityId]);

  // Ghim xong trên bản đồ → nhận toạ độ, form hiện lại
  useEffect(() => {
    if (!pinResult || !isOpen) return;
    const point = usePinPickStore.getState().consume('place');
    if (point) {
      setLocation({ lat: point.lat, lng: point.lng, via: 'pin', address: null });
      setLocationError(null);
    }
  }, [pinResult, isOpen]);

  // Form bị đóng/huỷ khi đang ghim → tắt chế độ ghim
  useEffect(() => {
    const st = usePinPickStore.getState();
    if (!isOpen && st.active && st.owner === 'place') st.cancel();
  }, [isOpen]);
  useEffect(
    () => () => {
      const st = usePinPickStore.getState();
      if (st.active && st.owner === 'place') st.cancel();
    },
    [],
  );

  const startPinPick = () => {
    usePinPickStore.getState().start(location ? { lat: location.lat, lng: location.lng } : null, 'place');
    onRevealMap?.();
  };

  const resetForm = () => {
    setTargetActivityId(initialActivityId ?? '');
    setActivityError(null);
    setError(null);
    setLocation(null);
    setLocationError(null);
  };

  const handleSwitchToMap = () => {
    resetForm();
    onClose();
    if (onSwitchToMap) {
      onSwitchToMap();
    } else {
      setTab('map');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setError(null);

    let hasErr = false;
    if (!location) {
      setLocationError(t('place.form.location.errRequired'));
      hasErr = true;
    }
    if (!targetActivityId) {
      setActivityError(t('workspace.activities.pickActivityRequired'));
      hasErr = true;
    }
    if (hasErr || !location) return;

    const finalName = derivePlaceName(location, t('place.form.location.viaPin'));

    useActivityStore.getState().setPendingTargetActivity(targetActivityId);
    try {
      const created = await addPlace(roomId, {
        name: finalName,
        category: 'OTHER',
        address: location.address || undefined,
        latitude: location.lat,
        longitude: location.lng,
        coords_source: 'MANUAL',
      });

      onPlaceCreated?.(created, targetActivityId || null);
      toast.success(t('place.form.success'));
      resetForm();
      onClose();
    } catch (err: unknown) {
      setError(describeApiError(err, t, 'place.form.errGeneric'));
    } finally {
      if (useActivityStore.getState().pendingTargetActivityId === targetActivityId) {
        useActivityStore.getState().setPendingTargetActivity(null);
      }
    }
  };

  return (
    <Sheet
      isOpen={isOpen && !picking}
      onClose={() => {
        resetForm();
        onClose();
      }}
      centered
      title={t('place.form.title')}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              resetForm();
              onClose();
            }}
            disabled={isLoading}
          >
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            form="place-form"
            loading={isLoading}
          >
            {t('place.form.submit')}
          </Button>
        </>
      }
    >
      <form id="place-form" onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-3 bg-danger-soft border border-danger/20 text-danger rounded-card text-caption font-medium">
            {error}
          </div>
        )}

        {/* 1. Vị trí quán (bắt buộc) */}
        <LocationField
          roomId={roomId}
          city={city}
          location={location}
          onChange={(loc) => {
            setLocation(loc);
            if (loc) setLocationError(null);
          }}
          onPickOnMap={startPinPick}
          error={locationError}
        />

        {/* 2. Thuộc hoạt động (bắt buộc — chọn có sẵn hoặc nhập mới) */}
        {!hasLockedActivity && (
          <ActivityTargetPicker
            selectedId={targetActivityId || null}
            onSelect={(actId) => {
              setTargetActivityId(actId);
              setActivityError(null);
            }}
            label={`${t('workspace.activities.formActivityLabel')} *`}
            error={activityError}
            compact
            testId="place-form-activity-picker"
          />
        )}

        {/* Gợi ý chọn trên bản đồ */}
        <div className="pt-1 text-center">
          <button
            type="button"
            onClick={handleSwitchToMap}
            className="inline-flex items-center gap-1.5 text-caption font-semibold text-accent-text hover:underline cursor-pointer"
          >
            <MapTrifold size={16} />
            <span>{t('place.orPickOnMap')}</span>
          </button>
        </div>
      </form>
    </Sheet>
  );
};
