import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button';
import { TextField } from '../ui/TextField';
import { Crosshair, MagnifyingGlass, MapPin, CircleNotch } from '../ui/Icon';
import { locateApi, type LocateCandidate } from '../../services/api/locateApi';
import { useRoomStore } from '../../store/useRoomStore';
import { cityFromCoords } from '../../room/city';
import type { SelfMember } from '../../types';
import { describeApiError, errorMessageKey } from '../../i18n/serverText';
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
  onPickOnMap: () => void;
  /** Ô tên đang đọc vị trí từ link vừa dán. */
  readingLink?: boolean;
  /** Thông báo dưới ô (vd. link không có toạ độ). */
  notice?: string | null;
  error?: string | null;
}

/**
 * Vị trí BẮT BUỘC của quán tự thêm (T4.2): không có toạ độ thì quán không tính được đường/OMP.
 * Ba cách: link bản đồ (dán ở ô tên), địa chỉ (Nominatim, chỉ gọi khi bấm Tìm), ghim trên bản đồ.
 */
export const LocationField: React.FC<LocationFieldProps> = ({
  roomId,
  city,
  location,
  onChange,
  onPickOnMap,
  readingLink = false,
  notice = null,
  error = null,
}) => {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<LocateCandidate[] | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  const currentMember = useRoomStore((s) => s.currentMember) as SelfMember | null;

  const runSearch = async () => {
    const q = query.trim();
    if (q.length < 3 || searching) return;
    setSearching(true);
    setSearchError(null);
    try {
      const myLat = currentMember?.origin_lat ?? undefined;
      const myLng = currentMember?.origin_lng ?? undefined;
      const myCity = myLat != null && myLng != null ? (cityFromCoords(myLat, myLng) ?? undefined) : city;
      setResults(
        await locateApi.searchAddress(roomId, q, {
          city: myCity,
          lat: myLat,
          lng: myLng,
        }),
      );
    } catch (err) {
      setResults(null);
      // Mã server đã biết (GEOCODER_UNAVAILABLE, mạng…) → câu của mã đó; còn lại → câu riêng của ô tìm
      setSearchError(
        errorMessageKey(err).startsWith('errors.generic')
          ? t('place.form.location.errSearch')
          : describeApiError(err, t),
      );
    } finally {
      setSearching(false);
    }
  };

  const choose = (c: LocateCandidate) => {
    onChange({
      lat: c.latitude,
      lng: c.longitude,
      via: 'address',
      address: c.address ? shortNominatimAddress(c.address) : null,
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
    <div role="group" aria-labelledby="place-location-label" className="space-y-2" data-testid="place-location">
      <p id="place-location-label" className="text-label font-medium text-ink">
        {t('place.form.location.label')} <span className="text-danger" aria-hidden="true">*</span>
      </p>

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
              <button
                type="button"
                onClick={onPickOnMap}
                className="text-caption font-semibold text-accent-text hover:underline cursor-pointer"
              >
                {t('place.form.location.repin')}
              </button>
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
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Enter ở ô địa chỉ = Tìm, không gửi cả form
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void runSearch();
                }
              }}
              containerClassName="flex-1"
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
              className="divide-y divide-line/60 overflow-hidden rounded-card border border-line"
              data-testid="place-location-results"
            >
              {results.map((c) => (
                <li key={`${c.latitude},${c.longitude}`}>
                  <button
                    type="button"
                    onClick={() => choose(c)}
                    className="flex w-full min-h-11 items-start gap-2 px-3 py-2 text-left hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text cursor-pointer"
                  >
                    <MapPin size={16} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
                    <span className="min-w-0">
                      {c.name && <span className="block text-label font-medium text-ink">{c.name}</span>}
                      {c.address && (
                        <span className="block text-caption text-ink-2">{shortNominatimAddress(c.address)}</span>
                      )}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          <Button
            type="button"
            variant="ghost"
            onClick={onPickOnMap}
            leftIcon={<Crosshair size={16} />}
          >
            {t('place.form.location.pickOnMap')}
          </Button>
        </div>
      )}

      {notice && !error && <p className="text-caption text-ink-2">{notice}</p>}
      {error ? (
        <p className="text-caption font-medium text-danger" role="alert">
          {error}
        </p>
      ) : (
        !location && <p className="text-caption text-ink-3">{t('place.form.location.hint')}</p>
      )}
    </div>
  );
};
