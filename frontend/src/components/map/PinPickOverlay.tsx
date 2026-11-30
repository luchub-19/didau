import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { usePinPickStore } from '../../store/usePinPickStore';
import { useMapStore } from '../../store/useMapStore';
import { Button } from '../ui/Button';
import { MapPin } from '../ui/Icon';

/** Zoom tối thiểu khi bắt đầu ghim quanh vị trí đã có (đủ thấy từng toà nhà). */
const PIN_ZOOM = 16;

export interface PinPickOverlayProps {
  map: MapLibreMap | null;
  mapError: boolean;
}

/**
 * Ghim vị trí quán tự thêm (T4.2): dấu ghim cố định giữa bản đồ (không bắt sự kiện), người dùng kéo bản đồ
 * cho đúng chỗ rồi bấm "Ghim ở đây" ⇒ lấy tâm bản đồ. Không thêm marker/layer, không đụng lớp quán.
 */
export function PinPickOverlay({ map, mapError }: PinPickOverlayProps) {
  const { t } = useTranslation();
  const active = usePinPickStore((s) => s.active);
  const initial = usePinPickStore((s) => s.initial);
  const cancel = usePinPickStore((s) => s.cancel);
  const confirm = usePinPickStore((s) => s.confirm);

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
          onClick={() => {
            if (!map) return;
            const c = map.getCenter();
            confirm({ lat: c.lat, lng: c.lng });
          }}
          data-testid="pin-pick-confirm"
        >
          {t('map.pinPick.confirm')}
        </Button>
      </div>
    </>
  );
}
