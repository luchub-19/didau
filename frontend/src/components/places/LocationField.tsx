import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { TextField } from '../ui/TextField';
import { Crosshair, MagnifyingGlass, MapPin, CircleNotch } from '../ui/Icon';
import { locateApi, type LocateCandidate } from '../../services/api/locateApi';
import { poiApi } from '../../services/api/poiApi';
import { useRoomStore } from '../../store/useRoomStore';
import { cityFromCoords } from '../../room/city';
import type { SelfMember } from '../../types';
import { describeApiError, errorMessageKey } from '../../i18n/serverText';
import { formatDistance } from '../../i18n/format';
import { useLanguage } from '../../i18n/useLanguage';
import {
  formatCoords,
  shortNominatimAddress,
  type PlaceLocation,
} from '../../room/placeLocation';

export interface LocationFieldProps {
  roomId: string;
  city?: string;
  location: PlaceLocation | null;
  onChange: (location: PlaceLocation | null) => void;
  /** Mở chế độ ghim trên bản đồ phòng (form ẩn đi trong lúc ghim). */
  onPickOnMap?: () => void;
  showLocationLabel?: boolean;
  autoFocus?: boolean;
  /** Ô tên đang đọc vị trí từ link vừa dán. */
  readingLink?: boolean;
  /** Thông báo dưới ô (vd. link không có toạ độ). */
  notice?: string | null;
  error?: string | null;
}

interface RankedCandidate extends LocateCandidate {
  distanceKm: number | null;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

function mergeAndSortByDistance(
  candidates: LocateCandidate[],
  refLat: number | undefined,
  refLng: number | undefined,
): RankedCandidate[] {
  const deduped: RankedCandidate[] = [];
  for (const c of candidates) {
    if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) continue;
    const duplicate = deduped.find(
      (existing) => haversineKm(existing.latitude, existing.longitude, c.latitude, c.longitude) < 0.06,
    );
    if (duplicate) {
      if (!duplicate.name && c.name) duplicate.name = c.name;
      if (!duplicate.address && c.address) duplicate.address = c.address;
      continue;
    }
    const distanceKm =
      refLat != null && refLng != null
        ? haversineKm(refLat, refLng, c.latitude, c.longitude)
        : null;
    deduped.push({ ...c, distanceKm });
  }

  if (refLat != null && refLng != null) {
    deduped.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
  }
  return deduped.slice(0, 8);
}

/**
 * Vị trí BẮT BUỘC của quán tự thêm (T4.2):
 * Gợi ý sát tên quán thật trên bản đồ & sắp xếp theo khoảng cách ngắn nhất từ vị trí người dùng đã chia sẻ.
 */
export const LocationField: React.FC<LocationFieldProps> = ({
  roomId,
  city,
  location,
  onChange,
  onPickOnMap,
  showLocationLabel = true,
  autoFocus = false,
  readingLink = false,
  notice = null,
  error = null,
}) => {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const locationLabelId = useId();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<RankedCandidate[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchSeqRef = useRef(0);

  const currentMember = useRoomStore((s) => s.currentMember) as SelfMember | null;
  const room = useRoomStore((s) => s.room);

  // Ưu tiên vị trí người dùng chia sẻ (GPS hoặc chọn bất kỳ trên bản đồ), fallback về tâm phòng
  const refLat = useMemo(
    () => currentMember?.origin_lat ?? room?.origin_lat ?? undefined,
    [currentMember?.origin_lat, room?.origin_lat],
  );
  const refLng = useMemo(
    () => currentMember?.origin_lng ?? room?.origin_lng ?? undefined,
    [currentMember?.origin_lng, room?.origin_lng],
  );
  const refCity = useMemo(
    () => (refLat != null && refLng != null ? (cityFromCoords(refLat, refLng) ?? city) : city),
    [refLat, refLng, city],
  );

  // Gợi ý live các quán thật trên bản đồ khi người dùng đang gõ (sắp gần -> xa từ vị trí chia sẻ)
  useEffect(() => {
    const q = query.trim();
    if (location || q.length < 2) {
      if (q.length < 2) {
        setResults(null);
        setSearchError(null);
      }
      return;
    }

    const seq = ++searchSeqRef.current;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const pois = await poiApi.searchPois({
            q,
            lat: refLat,
            lng: refLng,
            city: refCity,
            limit: 12,
          });
          if (searchSeqRef.current !== seq) return;
          if (pois.length > 0) {
            const mapped: LocateCandidate[] = pois.map((p) => ({
              name: p.name,
              address: p.address ?? null,
              latitude: p.lat,
              longitude: p.lng,
            }));
            setResults(mergeAndSortByDistance(mapped, refLat, refLng));
            setSearchError(null);
          }
        } catch {
          // Giữ yên trạng thái để người dùng có thể bấm nút Tìm đầy đủ
        }
      })();
    }, 260);

    return () => clearTimeout(timer);
  }, [query, location, refLat, refLng, refCity]);

  const runSearch = async () => {
    const q = query.trim();
    if (q.length < 3 || searching) return;
    const seq = ++searchSeqRef.current;
    setSearching(true);
    setSearchError(null);
    try {
      const [poisRes, nomRes] = await Promise.allSettled([
        poiApi.searchPois({
          q,
          lat: refLat,
          lng: refLng,
          city: refCity,
          limit: 12,
        }),
        locateApi.searchAddress(roomId, q, {
          city: refCity,
          lat: refLat,
          lng: refLng,
        }),
      ]);
      if (searchSeqRef.current !== seq) return;

      const combined: LocateCandidate[] = [];
      if (poisRes.status === 'fulfilled') {
        for (const p of poisRes.value) {
          combined.push({
            name: p.name,
            address: p.address ?? null,
            latitude: p.lat,
            longitude: p.lng,
          });
        }
      }
      if (nomRes.status === 'fulfilled') {
        combined.push(...nomRes.value);
      }

      if (combined.length === 0 && nomRes.status === 'rejected') {
        throw nomRes.reason;
      }

      setResults(mergeAndSortByDistance(combined, refLat, refLng));
    } catch (err) {
      if (searchSeqRef.current !== seq) return;
      setResults(null);
      setSearchError(
        errorMessageKey(err).startsWith('errors.generic')
          ? t('place.form.location.errSearch')
          : describeApiError(err, t),
      );
    } finally {
      if (searchSeqRef.current === seq) {
        setSearching(false);
      }
    }
  };

  const choose = (c: RankedCandidate) => {
    const shortAddr = c.address ? shortNominatimAddress(c.address) : '';
    const cleanName = c.name?.trim() || '';
    let formattedAddress: string | null = null;
    if (cleanName && shortAddr) {
      formattedAddress = shortAddr.toLowerCase().startsWith(cleanName.toLowerCase())
        ? shortAddr
        : `${cleanName}, ${shortAddr}`;
    } else {
      formattedAddress = cleanName || shortAddr || null;
    }

    onChange({
      lat: c.latitude,
      lng: c.longitude,
      via: 'address',
      address: formattedAddress,
    });
    setResults(null);
  };

  const viaText =
    location?.via === 'link'
      ? t('place.form.location.viaLink')
      : location?.via === 'pin'
        ? t('place.form.location.viaPin')
        : t('place.form.location.viaAddress');

  return (
    <div role={showLocationLabel ? 'group' : undefined} aria-labelledby={showLocationLabel ? locationLabelId : undefined} className="min-w-0 space-y-2" data-testid="place-location">
      {showLocationLabel && (
        <p id={locationLabelId} className="text-label font-medium text-ink">
          {t('place.form.location.label')} <span className="text-danger" aria-hidden="true">*</span>
        </p>
      )}

      {readingLink && (
        <p className="inline-flex items-center gap-1.5 text-caption text-ink-2" role="status">
          <CircleNotch size={14} className="animate-spin" aria-hidden="true" />
          {t('place.form.location.readingLink')}
        </p>
      )}

      {location ? (
        <div
          className="flex items-start gap-3 rounded-card border border-line bg-surface-2 p-3"
          data-testid="place-location-chosen"
        >
          <MapPin size={20} weight="fill" className="mt-0.5 shrink-0 text-accent-text" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-label font-semibold text-ink">{location.address || viaText}</p>
            <p className="text-caption text-ink-3 tabular-nums">
              {location.address ? `${viaText} · ` : ''}
              {formatCoords(location.lat, location.lng)}
            </p>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
              {onPickOnMap && (
                <button
                  type="button"
                  onClick={onPickOnMap}
                  className="text-caption font-semibold text-accent-text hover:underline cursor-pointer"
                >
                  {t('place.form.location.repin')}
                </button>
              )}
              <button
                type="button"
                onClick={() => onChange(null)}
                className="text-caption font-semibold text-ink-2 hover:underline cursor-pointer"
              >
                {t('place.form.location.change')}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-end gap-2">
            <TextField
              label={t('place.form.location.searchLabel')}
              placeholder={t('place.form.location.searchPlaceholder')}
              autoFocus={autoFocus}
              value={query}
              onChange={(e) => {
                searchSeqRef.current += 1;
                setQuery(e.target.value);
                setResults(null);
                setSearchError(null);
                setSearching(false);
              }}
              onKeyDown={(e) => {
                // Enter ở ô địa chỉ = Tìm, không gửi cả form
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void runSearch();
                }
              }}
              containerClassName="min-w-0 flex-1"
              enterKeyHint="search"
            />
            <Button
              type="button"
              variant="secondary"
              onClick={() => void runSearch()}
              loading={searching}
              disabled={query.trim().length < 3}
              leftIcon={<MagnifyingGlass size={16} />}
            >
              {t('place.form.location.searchButton')}
            </Button>
          </div>

          {searchError && <p className="text-caption text-danger">{searchError}</p>}

          {results && results.length === 0 && (
            <p className="text-caption text-ink-2">{t('place.form.location.noResults')}</p>
          )}
          {results && results.length > 0 && (
            <ul
              aria-label={t('place.form.location.resultsLabel')}
              className="max-h-60 divide-y divide-line/60 overflow-y-auto rounded-card border border-line bg-surface"
              data-testid="place-location-results"
            >
              {results.map((c) => (
                <li key={`${c.latitude},${c.longitude}`}>
                  <button
                    type="button"
                    onClick={() => choose(c)}
                    className="flex w-full min-h-11 items-start justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text cursor-pointer"
                  >
                    <span className="flex min-w-0 items-start gap-2">
                      <MapPin size={16} className="mt-0.5 shrink-0 text-accent-text" aria-hidden="true" />
                      <span className="min-w-0">
                        {c.name && <span className="block truncate text-label font-semibold text-ink">{c.name}</span>}
                        {c.address && (
                          <span className="block truncate text-caption text-ink-2">
                            {shortNominatimAddress(c.address)}
                          </span>
                        )}
                      </span>
                    </span>
                    {c.distanceKm != null && (
                      <span
                        data-testid="place-location-distance"
                        className="mt-0.5 shrink-0 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold tabular-nums text-accent-text"
                      >
                        {formatDistance(c.distanceKm, lang)}
                      </span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}

          {onPickOnMap && (
            <Button
              type="button"
              variant="ghost"
              onClick={onPickOnMap}
              leftIcon={<Crosshair size={16} />}
            >
              {t('place.form.location.pickOnMap')}
            </Button>
          )}
        </div>
      )}

      {notice && !error && <p className="text-caption text-ink-2">{notice}</p>}
      {error ? (
        <p className="text-caption font-medium text-danger" role="alert">
          {error}
        </p>
      ) : (
        !location && onPickOnMap && <p className="text-caption text-ink-3">{t('place.form.location.hint')}</p>
      )}
    </div>
  );
};
