import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { ArrowLeft, ArrowRight } from '../ui/Icon';
import { useMotionTier } from '../../motion/useMotionTier';
import type { PlaceCategory } from '../../types';
import { useMapThumb } from '../../room/mapThumb';
import { mapThumbTarget } from '../../room/placeView';

export interface GalleryPhoto {
  src: string;
  alt: string;
  /** Ảnh đại diện thương hiệu (T-118, không phải đúng quán này): hiện chú thích + ghi công tác giả/license. */
  brand?: { name: string; author: string; license: string; href: string | null };
  /** Ảnh minh hoạ theo món/loại quán (không phải ảnh quán): dải ghi "Ảnh minh hoạ · <món>" + tác giả/license. */
  dish?: { label: string; author: string; license: string; href: string | null };
  /** Ảnh nguồn mở của đúng quán (T-119, Commons; cả ảnh tuyển chọn lấy từ Commons): ghi công tác giả/license. */
  credit?: { author: string; license: string; href: string | null; provider?: 'mapillary' };
}

export interface PhotoGalleryProps {
  photos: readonly GalleryPhoto[];
  /** Không có ảnh → minh hoạ danh mục đầy khung. */
  category: PlaceCategory;
  /** Tên quán, dùng cho nhãn vùng ảnh. */
  placeName: string;
  /** `panel` 230px (desktop), `screen` 280px (mobile toàn màn) — DESIGN gđ5 §6.1. */
  size: 'panel' | 'screen';
  /** Toạ độ quán: không có ảnh thì vẽ bản đồ thu nhỏ quanh quán (T-117) thay minh hoạ. */
  lat?: number | null;
  lng?: number | null;
}

const HEIGHT = { panel: 'h-[230px]', screen: 'h-[280px]' } as const;
const HEIGHT_PX = { panel: 230, screen: 280 } as const;
/** Bề rộng mặc định trước khi đo được khung (panel = --ws-detail 500px; mobile ~ 440px). */
const DEFAULT_WIDTH = { panel: 500, screen: 440 } as const;

/** Làm tròn bề rộng lên bội 40 px để ít khoá cache, kẹp 320–1024. */
const thumbWidth = (w: number) => Math.min(1024, Math.max(320, Math.ceil(w / 40) * 40));

/** Không có ảnh: bản đồ thu nhỏ đầy khung khi vẽ xong (kèm ghi công OSM), còn lại là minh hoạ danh mục. */
const EmptyGallery: React.FC<Pick<PhotoGalleryProps, 'category' | 'placeName' | 'size' | 'lat' | 'lng'>> = ({
  category,
  placeName,
  size,
  lat,
  lng,
}) => {
  const { t } = useTranslation();
  const boxRef = useRef<HTMLDivElement | null>(null);
  // Đo khung trước rồi mới xin ảnh (xin theo cỡ mặc định rồi đổi cỡ = vẽ hai lần, tạo map thừa)
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    setWidth(thumbWidth(boxRef.current?.clientWidth || DEFAULT_WIDTH[size]));
  }, [size]);
  const sizePx = useMemo(() => ({ width: width ?? DEFAULT_WIDTH[size], height: HEIGHT_PX[size] }), [width, size]);
  const map = useMapThumb(width == null ? null : mapThumbTarget(null, category, lat, lng), sizePx);
  const meta = CATEGORY_METADATA[category] ?? CATEGORY_METADATA.OTHER;
  const Icon = meta.IconComponent;
  const mapRef = map.ref;
  const setRefs = useCallback(
    (el: HTMLDivElement | null) => {
      boxRef.current = el;
      mapRef(el);
    },
    [mapRef],
  );

  if (map.src) {
    return (
      <div
        ref={setRefs}
        className={`relative ${HEIGHT[size]} w-full overflow-hidden ${meta.bg}`}
        data-testid="gallery-map"
        role="img"
        aria-label={t('place.detail.mapThumbAlt', { name: placeName })}
      >
        <img src={map.src} alt="" decoding="async" draggable={false} className="h-full w-full object-cover" />
        <span className="absolute bottom-2 right-2 rounded-chip bg-surface px-2 py-0.5 text-caption text-ink-2 shadow-float">
          {t('place.detail.mapAttribution')}
        </span>
      </div>
    );
  }

  return (
    <div
      ref={setRefs}
      className={`${HEIGHT[size]} w-full flex items-center justify-center ${meta.bg} ${meta.text}`}
      data-testid="gallery-illustration"
      role="img"
      aria-label={t('place.detail.illustration', { category: t(meta.labelKey) })}
    >
      <Icon size={size === 'screen' ? 96 : 80} weight="duotone" aria-hidden="true" />
    </div>
  );
};

/**
 * Dải ghi công ở cuối khung (CC-BY/CC-BY-SA bắt buộc): ảnh thương hiệu (T-118) thêm nhãn "Ảnh của thương hiệu X" để nói
 * rõ không phải ảnh đúng chi nhánh; ảnh minh hoạ theo món thêm nhãn "Ảnh minh hoạ · <món>"; ảnh nguồn mở (T-119) chỉ ghi "Ảnh: tác giả · license"; ảnh Mapillary (M2) ghi "Ảnh đường phố · tác giả · license · Mapillary". Nền đặc (axe: không dùng
 * opacity cho chữ nhỏ); dải đè lên ảnh, không chiếm chỗ trong luồng → CLS 0.
 */
const CreditStrip: React.FC<{ photo: GalleryPhoto }> = ({ photo }) => {
  const { t } = useTranslation();
  const c = photo.brand ?? photo.dish ?? photo.credit;
  if (!c) return null;
  const street = !photo.brand && !photo.dish && photo.credit?.provider === 'mapillary';
  const text =
    photo.brand || photo.dish
    ? t('place.detail.brandCredit', { author: c.author, license: c.license })
    : t(street ? 'place.detail.streetCredit' : 'place.detail.photoCredit', { author: c.author, license: c.license });
  return (
    <p
      data-testid={photo.brand ? 'brand-credit' : photo.dish ? 'dish-credit' : 'photo-credit'}
      className="absolute inset-x-0 bottom-0 m-0 flex h-7 flex-nowrap items-center gap-x-2 overflow-hidden bg-surface px-3 text-caption text-ink-2"
    >
      {photo.brand && (
        <span className="shrink-0 font-semibold text-ink">{t('place.detail.brandPhoto', { brand: photo.brand.name })}</span>
      )}
      {photo.dish && (
        <span className="shrink-0 font-semibold text-ink">{t('place.detail.dishPhoto', { dish: photo.dish.label })}</span>
      )}
      {c.href ? (
        <a
          href={c.href}
          target="_blank"
          rel="noopener noreferrer"
          className="min-w-0 truncate underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
        >
          {text}
        </a>
      ) : (
        <span className="min-w-0 truncate">{text}</span>
      )}
    </p>
  );
};

/**
 * Bộ ảnh quán (không có ảnh → bản đồ thu nhỏ quanh quán / minh hoạ): cuộn ngang có snap (vuốt trên điện thoại), ← → khi focus vào vùng ảnh, nút trước/sau, chấm trang và
 * "1/N". Khung cao cố định nên ảnh tải sau không xô bố cục (CLS 0). Ảnh `loading="lazy"`.
 */
export const PhotoGallery: React.FC<PhotoGalleryProps> = ({ photos, category, placeName, size, lat, lng }) => {
  const { t } = useTranslation();
  const tier = useMotionTier();
  const trackId = useId();
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const count = photos.length;

  // Đổi quán (↑ ↓) → về ảnh đầu
  const firstSrc = photos[0]?.src;
  useEffect(() => {
    setIndex(0);
    trackRef.current?.scrollTo({ left: 0, behavior: 'auto' });
  }, [firstSrc]);

  const goTo = useCallback(
    (next: number) => {
      const el = trackRef.current;
      if (!el || count === 0) return;
      const i = Math.max(0, Math.min(count - 1, next));
      setIndex(i);
      el.scrollTo({ left: i * el.clientWidth, behavior: tier === 'static' ? 'auto' : 'smooth' });
    },
    [count, tier],
  );

  // Vị trí cuộn (vuốt tay) → trang hiện tại
  const onScroll = () => {
    const el = trackRef.current;
    if (!el || el.clientWidth === 0) return;
    const i = Math.round(el.scrollLeft / el.clientWidth);
    if (i !== index) setIndex(i);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      goTo(index + 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      goTo(index - 1);
    }
  };

  // Ảnh hiện tại có dải ghi công (cao 28 px) → nhấc "1/N" và chấm trang lên trên dải
  const credited = Boolean(photos[index]?.brand || photos[index]?.dish || photos[index]?.credit);

  if (count === 0) {
    return <EmptyGallery category={category} placeName={placeName} size={size} lat={lat} lng={lng} />;
  }

  return (
    <div
      className={`relative ${HEIGHT[size]} w-full bg-surface-2 group`}
      role="region"
      aria-roledescription={t('place.detail.galleryRole')}
      aria-label={t('place.detail.galleryLabel', { name: placeName })}
      data-testid="photo-gallery"
    >
      <div
        id={trackId}
        ref={trackRef}
        tabIndex={0}
        onScroll={onScroll}
        onKeyDown={onKeyDown}
        className="flex h-full w-full overflow-x-auto snap-x snap-mandatory overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-text"
        aria-label={t('place.detail.galleryHint')}
      >
        {photos.map((p, i) => (
          <img
            key={p.src}
            src={p.src}
            alt={p.alt}
            loading="lazy"
            decoding="async"
            draggable={false}
            aria-hidden={i !== index}
            className="h-full w-full shrink-0 snap-center object-cover"
          />
        ))}
      </div>

      {photos[index] && <CreditStrip photo={photos[index]} />}

      {count > 1 && (
        <>
          <span
            className={`absolute right-3 ${credited ? 'bottom-10' : 'bottom-3'} rounded-chip bg-ink/70 px-2.5 py-0.5 text-caption font-semibold text-bg tabular-nums`}
            aria-live="polite"
          >
            {t('place.detail.photoCount', { current: index + 1, total: count })}
          </span>
          <div
            className={`absolute inset-x-0 ${credited ? 'bottom-11' : 'bottom-4'} flex justify-center gap-1.5 pointer-events-none`}
            aria-hidden="true"
          >
            {photos.map((p, i) => (
              <span
                key={p.src}
                className={`h-1.5 rounded-full transition-[width,opacity] ${i === index ? 'w-4 bg-bg' : 'w-1.5 bg-bg/60'}`}
              />
            ))}
          </div>
          {/* Nút trước/sau: luôn có trên màn không vuốt được; ẩn khi đang ở đầu/cuối */}
          {index > 0 && (
            <button
              type="button"
              onClick={() => goTo(index - 1)}
              aria-controls={trackId}
              aria-label={t('place.detail.prevPhoto')}
              className="absolute left-2 top-1/2 -translate-y-1/2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface/90 text-ink shadow-float focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </button>
          )}
          {index < count - 1 && (
            <button
              type="button"
              onClick={() => goTo(index + 1)}
              aria-controls={trackId}
              aria-label={t('place.detail.nextPhoto')}
              className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-11 w-11 items-center justify-center rounded-full bg-surface/90 text-ink shadow-float focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
            >
              <ArrowRight size={20} aria-hidden="true" />
            </button>
          )}
        </>
      )}
    </div>
  );
};
