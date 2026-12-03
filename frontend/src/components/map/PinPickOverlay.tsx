import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { usePinPickStore, type LatLng, type PinPickOwner } from '../../store/usePinPickStore';
import { useMapStore } from '../../store/useMapStore';
import { Button } from '../ui/Button';
import { MapPin } from '../ui/Icon';

/** Zoom tối thiểu khi bắt đầu ghim quanh vị trí đã có (đủ thấy từng toà nhà). */
const PIN_ZOOM = 16;

export interface PinPickOverlayProps {
  map: MapLibreMap | null;
  mapError: boolean;
  /** Ghi đè state cho SSR/unit test (vì `renderToStaticMarkup` đọc `getInitialState()` của Zustand). */
  source?: { active?: boolean; owner?: PinPickOwner | null; initial?: LatLng | null };
}

/**
 * Ghim vị trí trên bản đồ (T4.2 & chọn vị trí xuất phát): dấu ghim cố định giữa bản đồ (không bắt sự kiện),
 * người dùng kéo bản đồ cho đúng chỗ rồi bấm xác nhận ⇒ lấy tâm bản đồ.
 */
export function PinPickOverlay({ map, mapError, source }: PinPickOverlayProps) {
  const { t } = useTranslation();
  const storeActive = usePinPickStore((s) => s.active);
  const storeOwner = usePinPickStore((s) => s.owner);
  const storeInitial = usePinPickStore((s) => s.initial);
  const active = source && 'active' in source ? Boolean(source.active) : storeActive;
  const owner = source && 'owner' in source ? (source.owner ?? null) : storeOwner;
  const initial = source && 'initial' in source ? (source.initial ?? null) : storeInitial;
  const cancel = usePinPickStore((s) => s.cancel);
  const confirm = usePinPickStore((s) => s.confirm);
  const isOriginPick = owner === 'origin';

  // Bắt đầu ghim: đóng trang chi tiết quán (che bản đồ) và nhảy tới vị trí đã có
  useEffect(() => {
    if (!active) return;
    useMapStore.getState().selectPoi(null);
    useMapStore.getState().selectPlace(null);
    if (map && initial) {
      map.jumpTo({ center: [initial.lng, initial.lat], zoom: Math.max(PIN_ZOOM, map.getZoom()) });
    }
  }, [active, map, initial]);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') cancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, cancel]);

  if (!active) return null;
  const ready = Boolean(map) && !mapError;

  const handleConfirm = () => {
    if (!map) return;
    const c = map.getCenter();
    confirm({ lat: c.lat, lng: c.lng });
  };

  if (isOriginPick) {
    return (
      <>
        {ready && (
          <div
            className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center"
            aria-hidden="true"
            data-testid="origin-pin-crosshair"
          >
            {/* Tâm ngắm classic: vòng tròn định vị + chữ thập mảnh + mũi ghim đặt đúng tâm bản đồ */}
            <span className="absolute h-10 w-10 rounded-full border-2 border-accent-text/60 bg-surface/10 shadow-sm" />
            <span className="absolute h-px w-6 bg-ink/50" />
            <span className="absolute h-6 w-px bg-ink/50" />
            <MapPin size={38} weight="fill" className="-translate-y-1/2 text-accent-text drop-shadow-md" />
            <span className="absolute h-2 w-2 rounded-full border border-surface bg-ink" />
          </div>
        )}

        {/* Popup xác nhận kiểu classic nổi gọn phía dưới, không che con trỏ ở giữa bản đồ */}
        <div
          role="dialog"
          aria-label={t('map.pinPick.originTitle')}
          data-testid="origin-pin-popup"
          className="absolute inset-x-3 bottom-4 z-30 mx-auto max-w-sm rounded-card border border-line bg-surface p-3.5 shadow-float"
        >
          <p className="text-label font-semibold text-ink">
            {ready ? t('map.pinPick.originTitle') : t('map.pinPick.unavailable')}
          </p>
          <p className="mt-0.5 text-caption text-ink-2">
            {t('map.pinPick.originHint')}
          </p>
          <div className="mt-3 flex items-center justify-end gap-2">
            <Button type="button" variant="secondary" onClick={cancel} data-testid="pin-pick-cancel">
              {t('map.pinPick.cancel')}
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={!ready}
              onClick={handleConfirm}
              data-testid="pin-pick-confirm"
            >
              {t('map.pinPick.originConfirm')}
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {ready && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center" aria-hidden="true">
          {/* Mũi ghim đặt đúng tâm bản đồ: icon cao 40px, dời lên nửa chiều cao */}
          <MapPin size={40} weight="fill" className="-translate-y-1/2 text-accent drop-shadow-md" />
          <span className="absolute h-1.5 w-1.5 rounded-full bg-ink/70" />
        </div>
      )}
      <div
        className="absolute inset-x-3 top-3 z-30 mx-auto max-w-md rounded-card border border-line bg-surface px-3 py-2 text-center text-label font-semibold text-ink shadow-float"
        role="status"
        data-testid="pin-pick-banner"
      >
        {ready ? t('map.pinPick.title') : t('map.pinPick.unavailable')}
      </div>
      <div className="absolute inset-x-3 bottom-3 z-30 mx-auto flex max-w-md gap-2">
        <Button type="button" variant="secondary" fullWidth onClick={cancel} className="shadow-float">
          {t('map.pinPick.cancel')}
        </Button>
        <Button
          type="button"
          variant="primary"
          fullWidth
          disabled={!ready}
          className="shadow-float"
          onClick={handleConfirm}
          data-testid="pin-pick-confirm"
        >
          {t('map.pinPick.confirm')}
        </Button>
      </div>
    </>
  );
}
