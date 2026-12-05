import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowLeft, Copy, ShareNetwork, IconButton, ThemeSwitcher } from '../ui';
import { RoomShareDialog } from '../room/RoomShareDialog';
import { copyText } from '../room/shareRoom';
import { useRoomPhase, type UseRoomPhaseResult } from '../../room/useRoomPhase';
import { PhaseStepper } from './PhaseStepper';
import { TimeWindowChip } from './TimeWindowChip';
import { Wordmark } from './Wordmark';
import { formatTimeWindow } from '../../i18n/format';
import { useLanguage } from '../../i18n/useLanguage';

export interface RoomTopBarProps {
  title: string;
  code: string;
  roomId: string;
  onGoHome: () => void;
  /** Giai đoạn do RoomPage tính một lần, dùng chung với RoomWorkspace; thiếu thì tự tính (test, nơi gọi khác). */
  phase?: UseRoomPhaseResult;
  /** Khung giờ rảnh của nhóm (chip sau mã phòng + dòng compact mobile). */
  timeWindow?: { startMinute: number; endMinute: number; eventDate?: string };
  /** "N đang xem" — đứng trước nút mời. */
  viewers?: React.ReactNode;
  /** Nút lịch sử chỉnh sửa kiểu Google Docs/Sheets. */
  historyButton?: React.ReactNode;
  /** Avatar + tên + vai trò (IdentityMenu) — cuối thanh. */
  identity?: React.ReactNode;
  /** Ẩn thanh 4 bước cứng khi dùng bố cục Kho -> Hoạt động. */
  hideStepper?: boolean;
}

export const RoomTopBar: React.FC<RoomTopBarProps> = ({
  title,
  code,
  roomId,
  onGoHome,
  phase,
  timeWindow,
  viewers,
  historyButton,
  identity,
  hideStepper = false,
}) => {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const ownPhase = useRoomPhase();
  const { step, viewStep, setViewStep } = phase ?? ownPhase;

  const handleCopyCode = () =>
    copyText(code, t('room.codeCopied'), t('invite.copyFailed'));

  return (
    <header className="bg-surface border-b border-line shrink-0 relative z-tabbar">
      <div className="grid grid-cols-1 gap-y-0.5 px-3 py-1 md:flex md:h-14 md:items-center md:justify-between md:gap-3 md:px-4 md:py-0">
        {/* Bên trái: Nút về trang chủ + Tên phòng + Mã phòng */}
        <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
          <IconButton
            icon={<ArrowLeft size={20} />}
            aria-label={t('common.back')}
            onClick={onGoHome}
            className="flex-shrink-0"
          />

          {/* Logo Tripper — ẩn ở điện thoại để nhường chỗ cho tên phòng */}
          <Wordmark variant="mark" size={30} className="hidden sm:inline-flex" />

          <div className="flex min-w-0 flex-1 items-center gap-2 md:flex-none">
            <h1 className="min-w-0 flex-1 truncate text-heading font-semibold text-ink md:max-w-md md:flex-auto">
              {title}
            </h1>

            <button
              type="button"
              onClick={handleCopyCode}
              aria-label={t('room.copyCode')}
              title={t('room.copyCode')}
              className="relative inline-flex items-center gap-1 px-2 py-0.5 rounded-field bg-surface-2 hover:bg-line text-ink-2 hover:text-ink text-caption tabular-nums tracking-wider font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text flex-shrink-0 before:absolute before:inset-x-0 before:-inset-y-[11px] before:content-['']"
            >
              {/* before: = vùng chạm mở rộng tới 44px mà không làm to nút (T-75) */}
              <span>{code}</span>
              <Copy size={13} aria-hidden="true" />
            </button>

            {timeWindow && (
              <TimeWindowChip {...timeWindow} className="hidden lg:inline-flex" />
            )}
          </div>
        </div>

        {/* Giữa: thanh 4 bước (desktop) */}
        {!hideStepper && (
          <PhaseStepper step={step} viewStep={viewStep} onViewStep={setViewStep} className="hidden md:block flex-shrink-0" />
        )}

        {/* Bên phải: N đang xem · giao diện · lịch sử · mời · avatar */}
        <div className="flex shrink-0 items-center justify-between gap-1 sm:gap-2">
          {viewers}
          <ThemeSwitcher tone="app" />
          {historyButton}

          <RoomShareDialog roomId={roomId} code={code} title={title}>
            {(open) => (
              <IconButton
                icon={<ShareNetwork size={20} />}
                aria-label={t('room.share')}
                aria-haspopup="dialog"
                onClick={open}
              />
            )}
          </RoomShareDialog>

          {identity}
        </div>
      </div>

      {/* Mobile: "Bước x/4 · tên" dưới tên phòng */}
      {!hideStepper && (
        <div className="md:hidden px-3 sm:px-4 pb-2 -mt-1">
          <PhaseStepper
            variant="compact"
            step={step}
            viewStep={viewStep}
            onViewStep={setViewStep}
            windowText={timeWindow ? formatTimeWindow(timeWindow.startMinute, timeWindow.endMinute, lang) : undefined}
          />
        </div>
      )}
    </header>
  );
};
