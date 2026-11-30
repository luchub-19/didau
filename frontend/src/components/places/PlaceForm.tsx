import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePlaceStore } from '../../store/usePlaceStore';
import { useActivityStore } from '../../store/useActivityStore';
import { useRoomStore } from '../../store/useRoomStore';
import { usePinPickStore } from '../../store/usePinPickStore';
import { locateApi } from '../../services/api/locateApi';
import { domainOf, looksLikeUrl, type PlaceLocation } from '../../room/placeLocation';
import { LocationField } from './LocationField';
import { sortActivities } from '../../room/activities';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { TextField } from '../ui/TextField';
import { Chip } from '../ui/Chip';
import { PRICE_TIERS, type PriceTier } from '../../room/budget';
import { MapTrifold, CaretDown, CaretUp } from '../ui/Icon';
import { toast } from '../ui/toastStore';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { useRoomTab } from '../shell/useRoomTab';
import { describeApiError } from '../../i18n/serverText';
import type { Place, PlaceCategory } from '../../types';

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

/** Chờ người dùng dán xong link rồi mới đọc vị trí. */
const LINK_DEBOUNCE_MS = 500;

// Chuyển chuỗi "HH:mm" thành số phút nguyên (0 - 1439)
function timeToMinutes(timeStr: string): number | undefined {
  if (!timeStr) return undefined;
  const parts = timeStr.split(':');
  if (parts.length !== 2) return undefined;
  const hours = parseInt(parts[0], 10);
  const mins = parseInt(parts[1], 10);
  if (isNaN(hours) || isNaN(mins)) return undefined;
  return hours * 60 + mins;
}

const CATEGORY_LIST: PlaceCategory[] = [
  'OTHER',
  'FOOD',
  'DRINK',
  'ENTERTAINMENT',
  'SIGHTSEEING',
  'ACCOMMODATION',
  'SHOPPING',
];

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
  const activities = useActivityStore((s) => s.activities);
  const orderedActivities = sortActivities(activities);

  const [nameOrUrl, setNameOrUrl] = useState('');
  const [category, setCategory] = useState<PlaceCategory>('OTHER');
  const [targetActivityId, setTargetActivityId] = useState<string>(initialActivityId ?? '');
  const [address, setAddress] = useState('');
  const [url, setUrl] = useState('');
  const [estimatedCost, setEstimatedCost] = useState('');
  // Mức giá chọn nhanh (lưu giá giữa khoảng); 'custom' = tự nhập số
  const [costTier, setCostTier] = useState<PriceTier['id'] | 'custom' | null>(null);
  const [openTime, setOpenTime] = useState('');
  const [closeTime, setCloseTime] = useState('');
  const [notes, setNotes] = useState('');
  const [showDetails, setShowDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // T4.2: vị trí bắt buộc (link bản đồ / địa chỉ / ghim)
  const city = useRoomStore((s) => s.room?.city);
  const [location, setLocation] = useState<PlaceLocation | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [linkNotice, setLinkNotice] = useState<string | null>(null);
  const [readingLink, setReadingLink] = useState(false);
  const resolvedLinkRef = useRef<string | null>(null);
  const picking = usePinPickStore((s) => s.active);
  const pinResult = usePinPickStore((s) => s.result);

  useEffect(() => {
    if (isOpen) {
      setTargetActivityId(initialActivityId ?? '');
    }
  }, [isOpen, initialActivityId]);

  // Dán link bản đồ vào ô tên → đọc vị trí (+ tên quán nếu link có) qua backend
  useEffect(() => {
    const link = nameOrUrl.trim();
    if (!isOpen || !looksLikeUrl(link) || resolvedLinkRef.current === link) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      resolvedLinkRef.current = link;
      setReadingLink(true);
      setLinkNotice(null);
      try {
        const res = await locateApi.resolveLink(roomId, link);
        if (cancelled) return;
        const hasCoords = res.latitude != null && res.longitude != null;
        if (hasCoords) {
          setLocation({ lat: res.latitude as number, lng: res.longitude as number, via: 'link', address: null });
          setLocationError(null);
        }
        if (res.name) {
          // Ô tên giữ tên quán; link chuyển xuống "Link tham khảo"
          setNameOrUrl(res.name);
          setUrl((u) => u || link);
          if (!hasCoords) setLinkNotice(t('place.form.location.linkNoCoords'));
        } else if (hasCoords) {
          setNameOrUrl('');
          setUrl((u) => u || link);
          setLinkNotice(t('place.form.location.linkNameFallback'));
        } else {
          setLinkNotice(t('place.form.location.linkNoCoords'));
        }
      } catch (err: unknown) {
        if (!cancelled) setLinkNotice(describeApiError(err, t, 'place.form.errGeneric'));
      } finally {
        if (!cancelled) setReadingLink(false);
      }
    }, LINK_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [nameOrUrl, isOpen, roomId, t]);

  // Ghim xong trên bản đồ → nhận toạ độ, form hiện lại
  useEffect(() => {
    if (!pinResult || !isOpen) return;
    const point = usePinPickStore.getState().consume();
    if (point) {
      setLocation({ lat: point.lat, lng: point.lng, via: 'pin', address: null });
      setLocationError(null);
    }
  }, [pinResult, isOpen]);

  // Form bị đóng/huỷ khi đang ghim → tắt chế độ ghim
  useEffect(() => {
    if (!isOpen && usePinPickStore.getState().active) usePinPickStore.getState().cancel();
  }, [isOpen]);
  useEffect(
    () => () => {
      if (usePinPickStore.getState().active) usePinPickStore.getState().cancel();
    },
    [],
  );

  const startPinPick = () => {
    usePinPickStore.getState().start(location ? { lat: location.lat, lng: location.lng } : null);
    onRevealMap?.();
  };

  const resetForm = () => {
    setNameOrUrl('');
    setCategory('OTHER');
    setTargetActivityId(initialActivityId ?? '');
    setAddress('');
    setUrl('');
    setEstimatedCost('');
    setCostTier(null);
    setOpenTime('');
    setCloseTime('');
    setNotes('');
    setShowDetails(false);
    setError(null);
    setLocation(null);
    setLocationError(null);
    setLinkNotice(null);
    setReadingLink(false);
    resolvedLinkRef.current = null;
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

    const trimmedInput = nameOrUrl.trim();
    if (!trimmedInput) {
      setError(t('place.form.errName'));
      return;
    }

    if (!location) {
      setLocationError(t('place.form.location.errRequired'));
      return;
    }

    const isUrl = looksLikeUrl(trimmedInput);
    const finalUrl = isUrl ? trimmedInput : (url.trim() || undefined);
    const finalName = isUrl ? domainOf(trimmedInput) : trimmedInput;

    try {
      const created = await addPlace(roomId, {
        name: finalName,
        category,
        address: address.trim() || location.address || undefined,
        latitude: location.lat,
        longitude: location.lng,
        coords_source: 'MANUAL',
        url: finalUrl,
        estimated_cost: estimatedCost ? Number(estimatedCost) : undefined,
        open_minute: timeToMinutes(openTime),
        close_minute: timeToMinutes(closeTime),
        notes: notes.trim() || undefined,
      });

      onPlaceCreated?.(created, targetActivityId || null);
      toast.success(t('place.form.success'));
      resetForm();
      onClose();
    } catch (err: unknown) {
      setError(describeApiError(err, t, 'place.form.errGeneric'));
    }
  };

  return (
    <Sheet
      isOpen={isOpen && !picking}
      onClose={() => {
        resetForm();
        onClose();
      }}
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

        {/* Ô đầu tiên: Tên quán hoặc link */}
        <TextField
          label={t('place.form.nameOrUrlLabel')}
          placeholder={t('place.form.nameOrUrlPlaceholder')}
          value={nameOrUrl}
          onChange={(e) => setNameOrUrl(e.target.value)}
          required
          autoFocus
        />

        {/* Vị trí bắt buộc (T4.2) */}
        <LocationField
          roomId={roomId}
          city={city}
          location={location}
          onChange={(loc) => {
            setLocation(loc);
            if (loc) setLocationError(null);
          }}
          onPickOnMap={startPinPick}
          readingLink={readingLink}
          notice={linkNotice}
          error={locationError}
        />

        {/* Danh mục tự nhận diện */}
        <div className="space-y-1.5">
          <label
            htmlFor="place-category-select"
            className="block text-label font-medium text-ink"
          >
            {t('place.form.categoryLabel')}
          </label>
          <select
            id="place-category-select"
            value={category}
            onChange={(e) => setCategory(e.target.value as PlaceCategory)}
            className="block w-full min-h-[44px] rounded-field border border-line bg-surface px-3 py-2 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
          >
            {CATEGORY_LIST.map((catKey) => (
              <option key={catKey} value={catKey}>
                {catKey === 'OTHER'
                  ? t('place.form.autoCategory')
                  : CATEGORY_METADATA[catKey].label}
              </option>
            ))}
          </select>
        </div>

        {/* Chặng hoạt động */}
        <div className="space-y-1.5">
          <label
            htmlFor="place-activity-select"
            className="block text-label font-medium text-ink"
          >
            {t('workspace.activities.formActivityLabel')}
          </label>
          <select
            id="place-activity-select"
            value={targetActivityId}
            onChange={(e) => setTargetActivityId(e.target.value)}
            className="block w-full min-h-[44px] rounded-field border border-line bg-surface px-3 py-2 text-body text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
          >
            <option value="">{t('workspace.activities.formActivityAuto')}</option>
            {orderedActivities.map((act) => (
              <option key={act.id} value={act.id}>
                {act.customTitle?.trim() ||
                  (act.presetKey
                    ? t(`workspace.activities.presets.${act.presetKey}`)
                    : t('workspace.activities.presets.hangout'))}
              </option>
            ))}
          </select>
        </div>

        {/* Nút bật/tắt Thêm chi tiết */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowDetails(!showDetails)}
            className="inline-flex items-center gap-1.5 text-label font-medium text-ink-2 [@media(hover:hover)]:hover:text-ink cursor-pointer select-none"
          >
            {showDetails ? <CaretUp size={16} /> : <CaretDown size={16} />}
            <span>{showDetails ? t('place.form.hideDetails') : t('place.form.moreDetails')}</span>
          </button>
        </div>

        {/* Vùng chi tiết thu gọn */}
        {showDetails && (
          <div className="space-y-3 pt-1 border-t border-line/60">
            <TextField
              label={t('place.form.addressLabel')}
              placeholder={t('place.form.addressPlaceholder')}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />

            <div role="group" aria-labelledby="place-form-cost-label" className="space-y-2">
              <p id="place-form-cost-label" className="text-label font-medium text-ink">
                {t('place.form.costLabel')}
              </p>
              <div className="flex flex-wrap gap-2">
                {PRICE_TIERS.map((tier) => (
                  <Chip
                    key={tier.id}
                    selected={costTier === tier.id}
                    onClick={() => {
                      // Bấm lại mức đang chọn = bỏ chọn (giá chưa rõ)
                      const next = costTier === tier.id ? null : tier.id;
                      setCostTier(next);
                      setEstimatedCost(next ? String(tier.value) : '');
                    }}
                  >
                    {t(`place.form.tier.${tier.id}`)}
                  </Chip>
                ))}
                <Chip
                  selected={costTier === 'custom'}
                  onClick={() => {
                    setCostTier(costTier === 'custom' ? null : 'custom');
                    if (costTier !== 'custom') setEstimatedCost('');
                  }}
                >
                  {t('place.form.tier.custom')}
                </Chip>
              </div>
              {costTier === 'custom' && (
                <TextField
                  label={t('place.form.costCustomLabel')}
                  type="number"
                  min="0"
                  step="5000"
                  placeholder={t('place.form.costPlaceholder')}
                  value={estimatedCost}
                  onChange={(e) => setEstimatedCost(e.target.value)}
                />
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={t('place.form.openTimeLabel')}
                type="time"
                value={openTime}
                onChange={(e) => setOpenTime(e.target.value)}
              />
              <TextField
                label={t('place.form.closeTimeLabel')}
                type="time"
                value={closeTime}
                onChange={(e) => setCloseTime(e.target.value)}
              />
            </div>

            <TextField
              label={t('place.form.urlLabel')}
              placeholder={t('place.form.urlPlaceholder')}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />

            <div className="space-y-1.5">
              <label
                htmlFor="place-notes"
                className="block text-label font-medium text-ink"
              >
                {t('place.form.notesLabel')}
              </label>
              <textarea
                id="place-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('place.form.notesPlaceholder')}
                className="block w-full rounded-field border border-line bg-surface p-3 text-body text-ink placeholder:text-ink-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
              />
            </div>
          </div>
        )}

        {/* Gợi ý chọn trên bản đồ */}
        <div className="pt-2 text-center">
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
