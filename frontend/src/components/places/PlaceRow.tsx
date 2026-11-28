import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useBrandData } from '../../brands/useBrandData';
import { useLanguage } from '../../i18n/useLanguage';
import { useMapStore } from '../../store/useMapStore';
import { usePlaceStore } from '../../store/usePlaceStore';
import { useRoomStore } from '../../store/useRoomStore';
import { useScheduleStore } from '../../store/useScheduleStore';
import { otherScheduleSpent } from '../../room/budget';
import { usePresenceStore } from '../../store/usePresenceStore';
import { CharacterAvatar } from '../ui/CharacterAvatar';
import { ConfirmSheet } from '../ui/ConfirmSheet';
import { Check, DotsThree, Trash, WarningCircle, X } from '../ui/Icon';
import { WhyPanel } from '../algo/WhyPanel';
import { formatMinutes } from '../algo/tieSuggestionLogic';
import { toast } from '../ui/toastStore';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { VoteButtons } from '../voting/VoteButtons';
import { markSharedOrigin } from '../../motion/viewTransition';
import { PresenceAvatars } from '../../stage/presence/PresenceAvatars';
import { clearHoverPlace, setHoverPlace } from '../../stage/presence/channel';
import { viewersByPlace } from '../../stage/presence/rules';
import { revealMemory } from '../../stage/reveal/triggers';
import {
  badgeFor,
  distanceToOrigin,
  formatDistance,
  formatPriceShort,
  likersOf,
  maxEtaOf,
  placeThumb,
  primaryLabel,
  type PlaceBadge,
} from '../../room/placeView';
import { curatedLoaded, loadCurated } from '../../room/curated';
import { useMapThumb } from '../../room/mapThumb';
import type { Place, PlacePriority, PriorityLabel, Room } from '../../types';

const ACCEPTED_TOAST_DELAY_MS = 800;
const MAX_LIKER_AVATARS = 3;

export interface PlaceRowProps {
  place: Place;
  roomId: string;
  /** Điểm hẹn + ngân sách của phòng (khoảng cách, nhãn "Vượt ngân sách"). */
  room?: Pick<Room, 'origin_lat' | 'origin_lng' | 'budget_limit'> | null;
  /** Các quán đang dẫn (tính một lần ở PlaceList); mặc định không quán nào dẫn. */
  leading?: ReadonlySet<string>;
  currentMemberId?: string;
  isHost?: boolean;
  isVotingDisabled?: boolean;
  onDeletePlace?: (placeId: string) => void;
  /** Bấm thẻ: mở quán + sáng ghim trên bản đồ. */
  onOpen?: (place: Place) => void;
  className?: string;
}

/** Ô 84 px (desktop) — map ẩn vẽ theo cỡ lớn nhất, ô 72 px trên điện thoại thu lại bằng `object-cover`. */
const ROW_THUMB_SIZE = { width: 84, height: 84 };

/**
 * Ảnh đại diện: ảnh thật khi có (tuyển chọn T-70 → nguồn mở T-119 → thương hiệu T-118); thiếu thì bản đồ thu nhỏ quanh quán (T-117), trong lúc chờ/không vẽ được
 * thì ô minh hoạ theo danh mục. Ô cỡ cố định nên ảnh đến sau không xô bố cục.
 */
const PlaceThumbBox: React.FC<{ place: Place }> = ({ place }) => {
  // Bộ tuyển chọn nạp lười (chunk JSON riêng, T-71): xong thì vẽ lại để có ảnh thật
  const [curated, setCurated] = useState(curatedLoaded);
  useEffect(() => {
    if (curated) return;
    let alive = true;
    loadCurated()
      .then((d) => alive && setCurated(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [curated]);
  const brands = useBrandData(Boolean(place.brand_key));
  const thumb = placeThumb(place, curated, brands);
  const mapThumb = useMapThumb(thumb.map, ROW_THUMB_SIZE);
  const src = thumb.src ?? mapThumb.src;
  const meta = CATEGORY_METADATA[thumb.category] ?? CATEGORY_METADATA.OTHER;
  const Icon = meta.IconComponent;
  return (
    <span
      ref={mapThumb.ref}
      aria-hidden="true"
      data-testid="place-thumb"
      data-thumb={thumb.src ? (thumb.brand ? 'brand' : thumb.open ? 'open' : 'photo') : mapThumb.src ? 'map' : 'icon'}
      className={`shrink-0 inline-flex items-center justify-center overflow-hidden rounded-field w-[72px] h-[72px] md:w-[84px] md:h-[84px] ${meta.bg} ${meta.text}`}
    >
      {src ? (
        <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
      ) : (
        <Icon size={32} weight="duotone" />
      )}
    </span>
  );
};

const BADGE_STYLE: Record<PlaceBadge, string> = {
  accepted: 'bg-success-soft text-success border-success/20',
  leading: 'bg-accent-soft text-accent-text border-accent/20',
  overBudget: 'bg-warning-soft text-warning border-warning/20',
};

/** Kiểu nhãn ưu tiên (DESIGN gđ6 §8): Đề xuất = accent; Nhiều phiếu nhưng khó kịp = pastel cảnh báo (không đỏ). */
const PRIORITY_STYLE: Record<PriorityLabel, string> = {
  RECOMMENDED: 'border-accent bg-accent text-ink',
  MOST_VOTED: 'border-line bg-surface-2 text-ink',
  SCHEDULE_SAFE: 'border-success/20 bg-success-soft text-success',
  MOST_VOTED_RISKY: 'border-warning/30 bg-warning-soft text-ink',
};

/** Nội dung "Vì sao?" của nhãn ưu tiên: các khoá đã dùng (rủi ro, phiếu, dư/thiếu giờ, người đi xa nhất). */
export const PriorityWhy: React.FC<{ label: PriorityLabel; priority: PlacePriority; upvotes: number }> = ({
  label,
  priority,
  upvotes,
}) => {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const slack = priority.slack_min;
  return (
    <div className="space-y-2 text-label leading-normal" data-testid="priority-why">
      <p>{t(`algo.priority.reason.${label}`)}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
        <dt className="text-ink-2">{t('algo.priority.keyRisk')}</dt>
        <dd>{t(`algo.priority.risk.${priority.risk}`)}</dd>
        <dt className="text-ink-2">{t('algo.priority.keyVotes')}</dt>
        <dd>{t('algo.priority.votes', { count: upvotes })}</dd>
        <dt className="text-ink-2">{t('algo.priority.keySlack')}</dt>
        <dd>
          {slack >= 0
            ? t('algo.priority.spare', { minutes: formatMinutes(slack, lang) })
            : t('algo.priority.short', { minutes: formatMinutes(-slack, lang) })}
        </dd>
        <dt className="text-ink-2">{t('algo.priority.keyMaxEta')}</dt>
        <dd>
          {priority.eta_unknown ? t('algo.priority.etaUnknown') : formatMinutes(priority.max_eta_min, lang)}
        </dd>
      </dl>
      {priority.hours_unknown && <p className="text-ink-2">{t('algo.priority.hoursUnknown')}</p>}
      <p className="text-caption text-ink-2">{t('algo.priority.rule')}</p>
    </div>
  );
};

/** Nhãn ưu tiên bấm được → "Vì sao?". Vùng chạm 44px nhưng không làm thẻ cao thêm (lề âm). */
const PriorityChip: React.FC<{ label: PriorityLabel; priority: PlacePriority; upvotes: number; name: string }> = ({
  label,
  priority,
  upvotes,
  name,
}) => {
  const { t } = useTranslation();
  const text = t(`algo.priority.label.${label}`);
  return (
    <WhyPanel
      className="!static"
      title={t('algo.priority.whyTitle', { label: text })}
      source={priority.eta_unknown ? null : priority.estimated ? 'ESTIMATE' : 'GOOGLE'}
      triggerAriaLabel={t('algo.priority.chipAria', { label: text, name })}
      triggerClassName="group/chip -my-[11px] inline-flex min-h-[44px] items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
      data-testid={`priority-${label}`}
      label={
        <span
          className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-caption font-semibold group-hover/chip:underline ${PRIORITY_STYLE[label]}`}
        >
          {label === 'MOST_VOTED_RISKY' && (
            <WarningCircle size={14} weight="fill" aria-hidden="true" className="shrink-0 text-warning" />
          )}
          {text}
        </span>
      }
    >
      <PriorityWhy label={label} priority={priority} upvotes={upvotes} />
    </WhyPanel>
  );
};

/** Menu ⋯ của thẻ: "Không" (bình chọn −1) và "Xoá" cho người có quyền. Esc/bấm ngoài thì đóng. */
const RowMenu: React.FC<{
  label: string;
  isDownvoted: boolean;
  canDelete: boolean;
  disabled: boolean;
  onDownvote: () => void;
  onDelete: () => void;
}> = ({ label, isDownvoted, canDelete, disabled, onDownvote, onDelete }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const itemClass =
    'flex w-full min-h-11 items-center gap-2 px-3 text-left text-label text-ink hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen((v) => !v)}
        data-testid="row-menu-trigger"
        className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-field text-ink-2 hover:bg-surface-2 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
      >
        <DotsThree size={22} weight="bold" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-content mt-1 min-w-44 overflow-hidden rounded-field border border-line bg-surface py-1 shadow-float"
        >
          <button
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              setOpen(false);
              onDownvote();
            }}
            className={itemClass}
            data-testid="row-menu-no"
          >
            <X size={16} weight="bold" className={isDownvoted ? 'text-danger' : 'text-ink-2'} />
            <span>{isDownvoted ? t('vote.cancelDisagree') : t('vote.disagree')}</span>
          </button>
          {canDelete && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onDelete();
              }}
              className={`${itemClass} text-danger`}
              data-testid="row-menu-delete"
            >
              <Trash size={16} />
              <span>{t('place.deletePlace')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export const PlaceRow: React.FC<PlaceRowProps> = ({
  place,
  roomId,
  room,
  leading,
  currentMemberId,
  isHost = false,
  isVotingDisabled = false,
  onDeletePlace,
  onOpen,
  className = '',
}) => {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const castVote = usePlaceStore((s) => s.castVote);
  const retractVote = usePlaceStore((s) => s.retractVote);
  const members = useRoomStore((s) => s.members);
  const pulses = usePresenceStore((s) => s.pulses);
  const peers = usePresenceStore((s) => s.peers);
  const [isConfirmDeleteOpen, setIsConfirmDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Khoảnh khắc chốt quán (T-53): quét sáng + toast (trừ khi màn công bố đã đọc tên quán)
  const prevStatusRef = useRef(place.status);
  const [isJustAccepted, setIsJustAccepted] = useState(false);
  useEffect(() => {
    if (prevStatusRef.current !== 'ACCEPTED' && place.status === 'ACCEPTED') {
      setIsJustAccepted(true);
      const toastTimer = setTimeout(() => {
        if (!revealMemory.recentlyRevealed(place.id)) toast.success(t('place.acceptedToast', { name: place.name }));
      }, ACCEPTED_TOAST_DELAY_MS);
      const timer = setTimeout(() => setIsJustAccepted(false), 600);
      prevStatusRef.current = place.status;
      return () => {
        clearTimeout(timer);
        clearTimeout(toastTimer);
      };
    }
    prevStatusRef.current = place.status;
  }, [place.status, place.id, place.name, t]);

  // Thẻ biến mất khi chuột còn trên nó thì không để lại tiêu điểm treo
  useEffect(() => () => clearHoverPlace(place.id), [place.id]);

  const isOwner = Boolean(currentMemberId && place.submitted_by_id === currentMemberId);
  const canDelete = Boolean((isHost || isOwner) && onDeletePlace);
  const isRejected = place.status === 'REJECTED';
  const locked = isVotingDisabled || isRejected;

  const scheduleItems = useScheduleStore((st) => st.items);
  const roomPlaces = usePlaceStore((st) => st.places);
  const badge = badgeFor(
    place,
    leading ?? new Set(),
    room?.budget_limit,
    otherScheduleSpent(place.id, scheduleItems, roomPlaces),
  );
  const badgeText =
    badge === 'accepted' ? t('place.accepted') : badge === 'leading' ? t('place.row.leading') : badge === 'overBudget' ? t('place.row.overBudget') : null;
  // ALGO-04 (T-90): một nhãn chính — "Đã chốt" thắng, nhãn ưu tiên thay chỗ nhãn gđ5
  const primary = primaryLabel(place, badge);
  const shownBadge = primary?.kind === 'badge' ? primary.badge : null;
  const maxEta = maxEtaOf(place);

  const meta = CATEGORY_METADATA[place.category] ?? CATEGORY_METADATA.OTHER;
  const distance = distanceToOrigin(place, room);
  const price = formatPriceShort(place.estimated_cost);
  const metaParts = [
    t(meta.labelKey),
    distance != null ? formatDistance(distance, lang) : null,
    price ?? t('place.row.priceUnknown'),
    maxEta != null ? t('algo.priority.maxEtaMeta', { minutes: formatMinutes(maxEta, lang) }) : null,
  ].filter((x): x is string => Boolean(x));

  const likerIds = useMemo(() => likersOf(place, pulses, currentMemberId), [place, pulses, currentMemberId]);
  // Ai đang xem quán này hiện ở PresenceAvatars (kèm nhịp phiếu); chỉ khi họ rời đi mới còn lại ở hàng "đã thích"
  const viewerIds = useMemo(() => viewersByPlace(peers, currentMemberId)[place.id] ?? [], [peers, currentMemberId, place.id]);
  const likers = useMemo(() => {
    const others = likerIds.filter((id) => !viewerIds.includes(id));
    const ids = currentMemberId && place.current_user_vote === 1 ? [currentMemberId, ...others] : others;
    return ids
      .map((id) => members.find((m) => m.id === id))
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .slice(0, MAX_LIKER_AVATARS);
  }, [likerIds, viewerIds, members, currentMemberId, place.current_user_vote]);

  let frame = 'border-line bg-surface';
  if (place.status === 'ACCEPTED') {
    frame = isJustAccepted ? 'place-card-lock-in bg-surface' : 'border-success ring-1 ring-success/20 bg-surface';
  } else if (shownBadge === 'leading') {
    frame = 'border-accent/40 bg-accent-soft/30';
  } else if (isRejected) {
    frame = 'border-line opacity-60 bg-surface-2';
  }

  const handleOpen = (e: React.MouseEvent<HTMLElement>) => {
    // Thẻ bay sang trang chi tiết ở lần chuyển ngay sau (T-62, view-transition-name động)
    markSharedOrigin(e.currentTarget.closest('article'));
    if (onOpen) onOpen(place);
    else useMapStore.getState().selectPlace(place.id);
  };

  // Rê chuột vào thẻ = đang xem quán này (chạm trên điện thoại không tính)
  const handlePointerEnter = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') setHoverPlace(place.id);
  };
  const handlePointerLeave = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse') setHoverPlace(null);
  };

  const handleDownvote = async () => {
    if (locked) return;
    try {
      if (place.current_user_vote === -1) await retractVote(roomId, place.id);
      else await castVote(roomId, place.id, -1);
    } catch {
      toast.error(t('vote.error'));
    }
  };

  const handleDeleteConfirm = async () => {
    if (!onDeletePlace) return;
    setIsDeleting(true);
    try {
      await onDeletePlace(place.id);
      setIsConfirmDeleteOpen(false);
      toast.success(t('place.deleteSuccess'));
    } catch {
      toast.error(t('place.deleteError'));
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <article
        data-testid="place-row"
        data-place-id={place.id}
        className={`relative flex items-center gap-3 rounded-card border p-3 transition-colors ${frame} ${className}`}
        onPointerEnter={handlePointerEnter}
        onPointerLeave={handlePointerLeave}
      >
        {/* Vùng bấm phủ cả thẻ = mở quán trên bản đồ. Nội dung nằm trên nhưng không nhận con trỏ, trừ nhãn ưu
            tiên ("Vì sao?") và cột phải — tránh lồng nút trong nút (T-90). */}
        <button
          type="button"
          onClick={handleOpen}
          aria-label={t('place.row.open', { name: place.name })}
          data-testid="place-row-open"
          className="absolute inset-0 rounded-card focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
        />
        <span className="pointer-events-none relative flex min-w-0 flex-1 items-center gap-3 text-left">
          <PlaceThumbBox place={place} />
          <span className="min-w-0 flex-1">
            <span className="block text-body font-bold leading-snug text-ink line-clamp-2">{place.name || ''}</span>
            <span className="mt-0.5 block line-clamp-2 text-label font-normal text-ink-2">{metaParts.join(' · ')}</span>
            {(primary || likers.length > 0 || viewerIds.length > 0) && (
              <span className="mt-1 flex items-center gap-2">
                {shownBadge && badgeText && (
                  <span
                    data-testid={`badge-${shownBadge}`}
                    className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-caption font-semibold ${BADGE_STYLE[shownBadge]}`}
                  >
                    {shownBadge === 'accepted' && (
                      <Check size={14} weight="bold" className={`shrink-0 ${isJustAccepted ? 'checkmark-draw' : ''}`} />
                    )}
                    {shownBadge === 'accepted' ? t('place.accepted') : badgeText}
                  </span>
                )}
                {primary?.kind === 'priority' && place.priority && (
                  <span className="pointer-events-auto">
                    <PriorityChip
                      label={primary.label}
                      priority={place.priority}
                      upvotes={place.upvotes ?? 0}
                      name={place.name}
                    />
                  </span>
                )}
                {likers.length > 0 && (
                  <span
                    className="flex -space-x-1.5"
                    data-testid="row-likers"
                    role="img"
                    aria-label={t('place.row.wantCount', { count: place.upvotes ?? 0 })}
                  >
                    {likers.map((m) => (
                      <span key={m.id} className="inline-flex rounded-field ring-2 ring-surface">
                        <CharacterAvatar avatarUrl={m.avatar_url} fallbackSeed={m.id} name={m.nickname} size={24} />
                      </span>
                    ))}
                  </span>
                )}
                <PresenceAvatars placeId={place.id} />
              </span>
            )}
          </span>
        </span>

        {/* Cột phải: avatar người thích/đang xem, ♥ + số, menu ⋯ */}
        <div className="relative flex shrink-0 flex-col items-end gap-1">
          <div className="flex items-center gap-1">
            <VoteButtons
              variant="heart"
              roomId={roomId}
              placeId={place.id}
              upvotes={place.upvotes ?? 0}
              downvotes={place.downvotes ?? 0}
              score={place.score ?? 0}
              currentUserVote={place.current_user_vote ?? 0}
              disabled={locked}
            />
            <RowMenu
              label={t('place.row.menu', { name: place.name })}
              isDownvoted={place.current_user_vote === -1}
              canDelete={canDelete}
              disabled={locked}
              onDownvote={handleDownvote}
              onDelete={() => setIsConfirmDeleteOpen(true)}
            />
          </div>
        </div>
      </article>

      {canDelete && (
        <ConfirmSheet
          isOpen={isConfirmDeleteOpen}
          onClose={() => setIsConfirmDeleteOpen(false)}
          onConfirm={handleDeleteConfirm}
          title={t('place.deleteConfirmTitle', { name: place.name })}
          description={t('place.deleteConfirmDesc')}
          confirmLabel={t('place.deletePlace')}
          variant="danger"
          loading={isDeleting}
        />
      )}
    </>
  );
};
