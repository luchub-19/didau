// "Xuất phát từ đâu?" (DESIGN gđ6 §8, CR-11): hàng trong menu avatar + Sheet nhỏ.
// Chia sẻ là TUỲ CHỌN. Nhóm chỉ thấy khu vực trung tâm; toạ độ của mình chỉ đi lên server, không hiện lại ở đâu cả.
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Member, Room, SelfMember } from '../../types';
import { Button, Sheet, toast } from '../ui';
import { CaretDown, MapPin } from '../ui/Icon';
import { useAlgoStore } from '../../store/useAlgoStore';
import { usePinPickStore } from '../../store/usePinPickStore';
import { useRoomStore } from '../../store/useRoomStore';
import { describeApiError } from '../../i18n/serverText';
import { locateOnce, originStatus, type GeoFailure } from '../../room/origin';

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
  /**
   * CR-18: bước hỏi nơi xuất phát khi vào phòng; người dùng có thể chọn không chia sẻ (onSkip) để vào vote nhóm
   * và sẽ bị loại khỏi công thức OMP hoà phiếu.
   */
  required?: boolean;
  onSkip?: () => void;
  /** Đưa người dùng sang tab Bản đồ khi mở chế độ chọn điểm xuất phát trên bản đồ. */
  onRevealMap?: () => void;
}

type Busy = null | 'locating' | 'saving';

export const OriginSetting: React.FC<OriginSettingProps> = ({
  room,
  isOpen,
  onClose,
  required = false,
  onSkip,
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
  const shared = originStatus(me) === 'shared';

  const close = useCallback(() => {
    setError(null);
    onClose();
  }, [onClose]);

  const handleSkip = () => {
    setError(null);
    onSkip?.();
  };

  const save = useCallback(
    async (point: { lat: number; lng: number } | null, label: string | null) => {
      setBusy('saving');
      setError(null);
      try {
        await updateMyOrigin(room.id, point);
        setOriginLabel(label);
        toast.success(point ? t('algo.origin.saved') : t('algo.origin.cleared'));
        close();
      } catch (err: unknown) {
        setError(describeApiError(err, t, 'UPDATE_ORIGIN_FAILED'));
      } finally {
        setBusy(null);
      }
    },
    [room.id, updateMyOrigin, setOriginLabel, t, close],
  );

  // Khi người dùng chỉnh xong con trỏ trên bản đồ và bấm OK → lưu toạ độ xuất phát tại tâm đó
  useEffect(() => {
    if (!pinResult || !isOpen) return;
    const point = usePinPickStore.getState().consume('origin');
    if (point) {
      void save(point, t('algo.origin.pinLabel'));
    }
  }, [pinResult, isOpen, save, t]);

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

  const shareCurrent = async () => {
    setBusy('locating');
    setError(null);
    try {
      const point = await locateOnce();
      await save(point, t('algo.origin.currentLabel'));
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
      description={
        required ? `${t('algo.origin.requiredDesc')} ${t('algo.origin.privacy')}` : t('algo.origin.privacy')
      }
    >
      <div className="space-y-3 pb-2" data-testid="origin-setting" data-required={required}>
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

        {/* Tuỳ chọn phụ kiểu classic: chọn một vị trí trên bản đồ + không muốn chia sẻ vị trí */}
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

          {onSkip && (
            <>
              <span className="text-line" aria-hidden="true">·</span>
              <button
                type="button"
                onClick={handleSkip}
                disabled={busy !== null}
                data-testid="origin-skip"
                className="text-ink-3 underline underline-offset-2 transition-colors hover:text-ink disabled:opacity-50"
              >
                {t('algo.origin.skip')}
              </button>
            </>
          )}
        </div>

        {shared && !required && (
          <Button
            variant="ghost"
            fullWidth
            onClick={() => void save(null, null)}
            disabled={busy !== null}
            data-testid="origin-clear"
          >
            {t('algo.origin.clear')}
          </Button>
        )}
      </div>
    </Sheet>
  );
};
