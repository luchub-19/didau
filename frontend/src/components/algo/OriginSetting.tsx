// "Xuất phát từ đâu?" (DESIGN gđ6 §8, CR-11): hàng trong menu avatar + Sheet nhỏ.
// Chia sẻ là TUỲ CHỌN. Nhóm chỉ thấy khu vực trung tâm; toạ độ của mình chỉ đi lên server, không hiện lại ở đâu cả.
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Member, OriginVisibility, Room, SelfMember } from '../../types';
import { Button, Sheet, toast } from '../ui';
import { CaretDown, Compass, Eye, MapPin, ShieldCheck } from '../ui/Icon';
import { LocationField } from '../places/LocationField';
import { useAlgoStore } from '../../store/useAlgoStore';
import { usePinPickStore } from '../../store/usePinPickStore';
import { useRoomStore } from '../../store/useRoomStore';
import { describeApiError } from '../../i18n/serverText';
import { locateOnce, originStatus, type GeoFailure } from '../../room/origin';
import type { PlaceLocation } from '../../room/placeLocation';

/* ---------- Hàng trong menu ---------- */

export interface OriginRowProps {
  onOpen: () => void;
  /** Ghi đè nguồn dữ liệu (test, vì SSR đọc store ở trạng thái đầu). */
  source?: { member?: Member | null; label?: string | null };
}

/** "Xuất phát từ: Chưa chia sẻ / Đã chia sẻ" — bấm mở Sheet. Đứng dưới "Thông tin chuyến". */
export const OriginRow: React.FC<OriginRowProps> = ({ onOpen, source }) => {
  const { t } = useTranslation();
  const storeMe = useRoomStore((s) => s.currentMember);
  const storeLabel = useAlgoStore((s) => s.originLabel);
  const me = source && 'member' in source ? (source.member ?? null) : storeMe;
  const label = source && 'label' in source ? (source.label ?? null) : storeLabel;
  const shared = originStatus(me) === 'shared';
  const value = shared ? (label ?? t('algo.origin.shared')) : t('algo.origin.none');

  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="origin-row"
      data-shared={shared}
      className="flex min-h-[44px] w-full items-center gap-3 rounded-card border border-line bg-surface px-4 py-2 text-left transition-colors hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
    >
      <MapPin size={20} weight={shared ? 'fill' : 'regular'} className={shared ? 'text-accent-text' : 'text-ink-2'} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-caption text-ink-2">{t('algo.origin.rowLabel')}</span>
        <span className="block truncate text-body font-medium text-ink" data-testid="origin-row-value">
          {value}
        </span>
      </span>
      <CaretDown size={14} className="-rotate-90 text-ink-2" aria-hidden="true" />
    </button>
  );
};

/* ---------- Sheet ---------- */

export interface OriginSettingProps {
  room: Pick<Room, 'id' | 'origin_lat' | 'origin_lng' | 'city'>;
  isOpen: boolean;
  onClose: () => void;
  /** Bước bắt buộc hỏi nơi xuất phát khi vào/tạo phòng để tính toán điểm hẹn. */
  required?: boolean;
  /** Đưa người dùng sang tab Bản đồ khi mở chế độ chọn điểm xuất phát trên bản đồ. */
  onRevealMap?: () => void;
}

type Busy = null | 'locating' | 'saving';

const VISIBILITY_OPTIONS = [
  {
    id: 'HIDDEN',
    labelKey: 'algo.origin.visibilityHidden',
    descKey: 'algo.origin.visibilityHiddenDesc',
    testId: 'origin-visibility-hidden',
    Icon: ShieldCheck,
  },
  {
    id: 'AREA',
    labelKey: 'algo.origin.visibilityArea',
    descKey: 'algo.origin.visibilityAreaDesc',
    testId: 'origin-visibility-area',
    Icon: Compass,
  },
  {
    id: 'EXACT',
    labelKey: 'algo.origin.visibilityExact',
    descKey: 'algo.origin.visibilityExactDesc',
    testId: 'origin-visibility-exact',
    Icon: Eye,
  },
] as const satisfies readonly {
  id: OriginVisibility;
  labelKey: string;
  descKey: string;
  testId: string;
  Icon: typeof ShieldCheck;
}[];

export const OriginSetting: React.FC<OriginSettingProps> = ({
  room,
  isOpen,
  onClose,
  required = false,
  onRevealMap,
}) => {
  const { t } = useTranslation();
  const me = useRoomStore((s) => s.currentMember) as SelfMember | null;
  const updateMyOrigin = useRoomStore((s) => s.updateMyOrigin);
  const setOriginLabel = useAlgoStore((s) => s.setOriginLabel);
  const pinActive = usePinPickStore((s) => s.active);
  const pinOwner = usePinPickStore((s) => s.owner);
  const pinResult = usePinPickStore((s) => s.result);
  const pickingOrigin = pinActive && pinOwner === 'origin';
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [visibility, setVisibility] = useState<OriginVisibility>(me?.origin_visibility ?? 'HIDDEN');
  const [enteringAddress, setEnteringAddress] = useState(false);
  const [address, setAddress] = useState<PlaceLocation | null>(null);

  useEffect(() => {
    if (me?.origin_visibility) {
      setVisibility(me.origin_visibility);
    }
  }, [me?.origin_visibility]);

  const close = useCallback(() => {
    setError(null);
    setEnteringAddress(false);
    setAddress(null);
    onClose();
  }, [onClose]);

  const save = useCallback(
    async (
      point: { lat: number; lng: number },
      label: string | null,
      nextVisibility: OriginVisibility = visibility,
    ) => {
      setBusy('saving');
      setError(null);
      try {
        await updateMyOrigin(room.id, point, nextVisibility);
        setOriginLabel(label);
        toast.success(t('algo.origin.saved'));
        close();
      } catch (err: unknown) {
        setError(describeApiError(err, t, 'UPDATE_ORIGIN_FAILED'));
      } finally {
        setBusy(null);
      }
    },
    [room.id, updateMyOrigin, setOriginLabel, t, close, visibility],
  );

  // Khi người dùng chỉnh xong con trỏ trên bản đồ và bấm OK → lưu toạ độ xuất phát tại tâm đó
  useEffect(() => {
    if (!pinResult || !isOpen) return;
    const point = usePinPickStore.getState().consume('origin');
    if (point) {
      void save(point, t('algo.origin.pinLabel'), visibility);
    }
  }, [pinResult, isOpen, save, t, visibility]);

  // Nếu modal bị đóng hoặc unmount trong lúc đang chọn trên bản đồ → huỷ chế độ ghim
  useEffect(() => {
    const st = usePinPickStore.getState();
    if (!isOpen && st.active && st.owner === 'origin') st.cancel();
  }, [isOpen]);
  useEffect(
    () => () => {
      const st = usePinPickStore.getState();
      if (st.active && st.owner === 'origin') st.cancel();
    },
    [],
  );

  const selectVisibility = async (nextVisibility: OriginVisibility) => {
    setVisibility(nextVisibility);
    if (me?.has_origin && me.origin_lat != null && me.origin_lng != null) {
      setBusy('saving');
      setError(null);
      try {
        await updateMyOrigin(room.id, { lat: me.origin_lat, lng: me.origin_lng }, nextVisibility);
        toast.success(t('algo.origin.visibilitySaved'));
      } catch (err: unknown) {
        setError(describeApiError(err, t, 'UPDATE_ORIGIN_FAILED'));
      } finally {
        setBusy(null);
      }
    }
  };

  const activeVisOption = VISIBILITY_OPTIONS.find((opt) => opt.id === visibility) ?? VISIBILITY_OPTIONS[0];

  const shareCurrent = async () => {
    setBusy('locating');
    setError(null);
    try {
      const point = await locateOnce();
      await save(point, t('algo.origin.currentLabel'), visibility);
    } catch (failure: unknown) {
      setBusy(null);
      setError(failure === ('denied' satisfies GeoFailure) ? t('algo.origin.errDenied') : t('algo.origin.errUnavailable'));
    }
  };

  const startPickOnMap = () => {
    setError(null);
    const initial =
      me && typeof me.origin_lat === 'number' && typeof me.origin_lng === 'number'
        ? { lat: me.origin_lat, lng: me.origin_lng }
        : null;
    usePinPickStore.getState().start(initial, 'origin');
    onRevealMap?.();
  };

  return (
    <Sheet
      isOpen={isOpen && !pickingOrigin}
      onClose={close}
      dismissible={!required}
      title={required ? t('algo.origin.requiredTitle') : t('algo.origin.sheetTitle')}
      description={required ? t('algo.origin.requiredDesc') : undefined}
    >
      <div className="space-y-3 pb-2" data-testid="origin-setting" data-required={required}>
        {/* Map visibility selector (HIDDEN / AREA / EXACT) */}
        <div className="rounded-field border border-line bg-surface-2/60 p-2.5 space-y-2">
          <div className="text-caption font-semibold text-ink">{t('algo.origin.visibilityLabel')}</div>
          <div className="grid grid-cols-3 gap-1 rounded-field border border-line bg-surface p-1" role="radiogroup" aria-label={t('algo.origin.visibilityLabel')}>
            {VISIBILITY_OPTIONS.map((opt) => {
              const selected = visibility === opt.id;
              const IconComp = opt.Icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={busy !== null}
                  onClick={() => void selectVisibility(opt.id)}
                  data-testid={opt.testId}
                  className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition-colors disabled:opacity-50 ${
                    selected
                      ? 'bg-accent text-ink shadow-xs'
                      : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                  }`}
                >
                  <IconComp size={13} weight={selected ? 'fill' : 'regular'} aria-hidden="true" />
                  <span className="truncate">{t(opt.labelKey)}</span>
                </button>
              );
            })}
          </div>
          <p className="text-caption text-ink-2 leading-snug" data-testid="origin-visibility-desc">
            {t(activeVisOption.descKey)}
          </p>
        </div>

        <Button
          variant="primary"
          fullWidth
          onClick={() => void shareCurrent()}
          loading={busy === 'locating'}
          disabled={busy !== null}
          leftIcon={<MapPin size={18} weight="fill" aria-hidden="true" />}
          data-testid="origin-use-current"
        >
          {busy === 'locating' ? t('algo.origin.locating') : t('algo.origin.useCurrent')}
        </Button>

        {error && (
          <p role="alert" className="text-caption text-danger" data-testid="origin-error">
            {error}
          </p>
        )}

        {/* Tuỳ chọn phụ: chọn một vị trí trên bản đồ */}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-1 text-caption">
          <button
            type="button"
            onClick={startPickOnMap}
            disabled={busy !== null}
            data-testid="origin-pick-on-map"
            className="text-ink-2 underline underline-offset-2 transition-colors hover:text-ink disabled:opacity-50"
          >
            {t('algo.origin.pickOnMapLabel')}
          </button>
        </div>

        {enteringAddress ? (
          <fieldset disabled={busy !== null} className="min-w-0 space-y-3 border-t border-line pt-3">
            <LocationField
              roomId={room.id}
              city={room.city ?? undefined}
              location={address}
              onChange={setAddress}
              showLocationLabel={false}
              autoFocus
            />
            {address && (
              <Button
                fullWidth
                loading={busy === 'saving'}
                onClick={() => void save(address, address.address)}
              >
                {t('algo.origin.saveAddress')}
              </Button>
            )}
          </fieldset>
        ) : (
          <Button
            variant="ghost"
            fullWidth
            onClick={() => {
              setError(null);
              setEnteringAddress(true);
            }}
            disabled={busy !== null}
            data-testid="origin-enter-address"
          >
            {t('algo.origin.enterAddress')}
          </Button>
        )}
      </div>
    </Sheet>
  );
};
