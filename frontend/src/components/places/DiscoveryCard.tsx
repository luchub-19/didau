import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Member, PlaceCategory } from '../../types';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { Avatar } from '../ui/Avatar';
import { Check, Plus } from '../ui/Icon';
import { useLiveVenuePhoto } from '../../hooks/useVenuePhoto';
import { useMapThumb } from '../../room/mapThumb';
import { cardPhotoSrc, mapThumbTarget } from '../../room/placeView';

/** Ô ảnh 4:3 của thẻ 200 px. */
const CARD_THUMB_SIZE = { width: 200, height: 150 };

export interface DiscoveryCardProps {
  name: string;
  category: PlaceCategory;
  /** Ảnh thu nhỏ thật; null → bản đồ thu nhỏ quanh quán (nếu có toạ độ), rồi ô minh hoạ theo danh mục. */
  thumb: string | null;
  /** `thumb` là ảnh minh hoạ theo món, không phải ảnh quán → nhãn "Minh hoạ" ở góc dưới ảnh. */
  illustration?: boolean;
  /** Toạ độ quán cho bản đồ thu nhỏ (T-117); thiếu thì chỉ có minh hoạ. */
  lat?: number | null;
  lng?: number | null;
  /** Thành phố của phòng để tra cứu API ảnh Wikimedia/Wikipedia khi thiếu ảnh tĩnh. */
  city?: string | null;
  /** Một dòng meta (khoảng cách · giá · món). */
  meta: string;
  /** Đã trong danh sách → nút ＋ thành ✓ "Đã thêm". */
  added: boolean;
  adding?: boolean;
  /** Bấm thẻ = mở trang chi tiết. */
  onOpen: () => void;
  /** Thiếu thì không có nút ＋ (quán đã trong danh sách ở dải "Nhóm đang để ý"). Nhận nút ＋ để bảng chọn chặng neo vào. */
  onAdd?: (anchor: HTMLButtonElement) => void;
  /** Bảng "Thêm vào hoạt động nào?" đang mở từ nút ＋ của thẻ này. */
  addExpanded?: boolean;
  /** Đã đủ số quán được đề xuất (CR-14): nút ＋ khoá, `title` nêu lý do. */
  addLockedReason?: string;
  /** Dải "Nhóm đang để ý": người đang xem (tối đa 3 + "+N"). */
  viewers?: Member[];
  extraViewers?: number;
}

/** Thẻ gợi ý 200px: ảnh 4:3 · tên · 1 dòng meta · nút ＋ 44px thêm một chạm (DESIGN gđ5 §7). */
export const DiscoveryCard: React.FC<DiscoveryCardProps> = ({
  name,
  category,
  thumb,
  illustration = false,
  lat,
  lng,
  city,
  meta,
  added,
  adding = false,
  onOpen,
  onAdd,
  addExpanded = false,
  addLockedReason,
  viewers,
  extraViewers = 0,
}) => {
  const { t } = useTranslation();
  const cat = CATEGORY_METADATA[category] ?? CATEGORY_METADATA.OTHER;
  const Icon = cat.IconComponent;
  // Khi chưa có ảnh tĩnh (curated / brand / dish), gọi API ảnh Wikimedia/Wikipedia thay vì để ảnh bản đồ
  const livePhoto = useLiveVenuePhoto(name, !thumb, city);
  const resolvedPhoto = thumb ?? livePhoto.url;
  const mapThumb = useMapThumb(mapThumbTarget(resolvedPhoto, category, lat, lng), CARD_THUMB_SIZE);
  // Ảnh Wikimedia tra trực tiếp: tải bậc 330 px thay vì ~960 px (nhẹ ~6×, máy yếu/mạng chậm hiện nhanh hơn)
  const src = resolvedPhoto ? cardPhotoSrc(resolvedPhoto) : mapThumb.src;

  return (
    <div
      data-testid="discovery-card"
      data-added={added ? 'true' : 'false'}
      className="group relative w-[200px] shrink-0 snap-start rounded-card border border-line bg-surface transition-[transform,border-color] duration-150 ease-out motion-reduce:transition-none [@media(hover:hover)]:hover:-translate-y-0.5 [@media(hover:hover)]:hover:border-accent/45 motion-reduce:hover:translate-y-0"
    >
      <button
        type="button"
        onClick={onOpen}
        className="block w-full rounded-card text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
      >
        <span
          ref={mapThumb.ref}
          aria-hidden="true"
          data-thumb={resolvedPhoto ? (thumb && illustration ? 'dish' : 'photo') : mapThumb.src ? 'map' : 'icon'}
          className={`relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-t-card ${cat.bg} ${cat.text}`}
        >
          {src ? (
            <img src={src} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
          ) : (
            <Icon size={36} weight="duotone" />
          )}
          {thumb && illustration && (
            <span
              data-testid="discovery-illustration"
              className="absolute bottom-2 left-2 rounded-chip bg-surface px-2 py-0.5 text-caption font-semibold text-ink-2"
            >
              {t('discovery.illustration')}
            </span>
          )}
        </span>
        <span className="block px-3 pb-3 pt-2.5">
          <span className="block truncate text-[16px] font-semibold leading-snug text-ink">{name}</span>
          <span className="mt-0.5 block truncate text-[14px] text-ink-2">{meta}</span>
        </span>
      </button>

      {viewers && viewers.length > 0 && (
        <span className="absolute left-2 top-2 flex items-center -space-x-2" data-testid="discovery-viewers">
          {viewers.map((m) => (
            <Avatar
              key={m.id}
              name={m.nickname}
              avatarUrl={m.avatar_url}
              seed={m.id}
              size="sm"
              className="ring-2 ring-surface"
            />
          ))}
          {extraViewers > 0 && (
            <span className="ml-1 inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-surface px-1.5 text-caption font-semibold text-ink-2 ring-2 ring-surface">
              +{extraViewers}
            </span>
          )}
        </span>
      )}

      {added ? (
        <span
          data-testid="discovery-added"
          className="absolute right-2 top-2 inline-flex min-h-[44px] items-center gap-1 rounded-full bg-surface px-3 text-label font-semibold text-success shadow-float"
        >
          <Check size={16} weight="bold" aria-hidden="true" />
          {t('discovery.added')}
        </span>
      ) : (
        onAdd && (
          <button
            type="button"
            onClick={(e) => onAdd(e.currentTarget)}
            disabled={adding || Boolean(addLockedReason)}
            aria-label={t('discovery.addAria', { name })}
            aria-haspopup="dialog"
            aria-expanded={addExpanded}
            aria-controls={addExpanded ? 'discovery-add-popover' : undefined}
            title={addLockedReason ?? t('discovery.add')}
            data-locked={addLockedReason ? 'true' : undefined}
            data-testid="discovery-add"
            className={`absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-accent text-ink shadow-float transition-[transform,background-color] duration-150 ease-out motion-reduce:transition-none [@media(hover:hover)]:hover:scale-110 [@media(hover:hover)]:hover:bg-accent-hover motion-reduce:hover:scale-100 active:scale-95 disabled:opacity-60 disabled:hover:scale-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-text ${
              // Giữ bg-accent (luật màu chữ on-accent ở base.css), đè nền khi bảng đang mở
              addExpanded ? '!bg-accent-hover' : ''
            }`}
          >
            <Plus
              size={20}
              weight="bold"
              aria-hidden="true"
              className={`transition-transform duration-150 motion-reduce:transition-none ${addExpanded ? 'rotate-45' : ''}`}
            />
          </button>
        )
      )}
    </div>
  );
};

/** Khung chờ của một thẻ (skeleton dải). */
export const DiscoveryCardSkeleton: React.FC = () => (
  <div aria-hidden="true" className="w-[200px] shrink-0 snap-start rounded-card border border-line bg-surface">
    <div className="aspect-[4/3] w-full animate-pulse rounded-t-card bg-surface-2" />
    <div className="space-y-2 px-3 pb-3 pt-2.5">
      <div className="h-4 w-4/5 animate-pulse rounded bg-surface-2" />
      <div className="h-3.5 w-3/5 animate-pulse rounded bg-surface-2" />
    </div>
  </div>
);
