import { useEffect, useMemo, useState } from 'react';
import apiClient from '../services/api/client';
import { curatedLoaded, curatedPhotos, findCurated, loadCurated, openPhotos, type CuratedData } from '../room/curated';
import { brandPhoto, matchBrandKeyByName } from '../brands/brands';
import { useBrandData } from '../brands/useBrandData';
import { dishPhoto } from '../dishes/dishes';
import { useDishData } from '../dishes/useDishData';
import type { PlaceCategory } from '../types';

interface LivePhotoCacheEntry {
  url: string | null;
  source: string | null;
}

const livePhotoCache = new Map<string, LivePhotoCacheEntry>();
const inflightRequests = new Map<string, Promise<LivePhotoCacheEntry>>();

function normalizePhotoKey(name: string): string {
  return name.trim().toLowerCase();
}

async function fetchLiveVenuePhoto(name: string, city?: string | null): Promise<LivePhotoCacheEntry> {
  const key = normalizePhotoKey(name);
  if (!key) return { url: null, source: null };
  const cached = livePhotoCache.get(key);
  if (cached) return cached;

  let pending = inflightRequests.get(key);
  if (!pending) {
    pending = apiClient
      .get<{ url: string | null; source: string | null }>('/pois/photo', {
        params: { name, ...(city ? { city } : {}) },
      })
      .then((res) => {
        const entry: LivePhotoCacheEntry = {
          url: res.data?.url ?? null,
          source: res.data?.source ?? null,
        };
        livePhotoCache.set(key, entry);
        return entry;
      })
      .catch(() => {
        const empty: LivePhotoCacheEntry = { url: null, source: null };
        livePhotoCache.set(key, empty);
        return empty;
      })
      .finally(() => {
        inflightRequests.delete(key);
      });
    inflightRequests.set(key, pending);
  }
  return pending;
}

/**
 * Tra cứu ảnh trực tiếp từ API `/pois/photo` (Wikimedia/Wikipedia, có cache chung với `useVenuePhoto`).
 * Dùng cho các thẻ chưa có ảnh tĩnh (curated / brand / dish) như DiscoveryCard trong Browse spots.
 */
export function useLiveVenuePhoto(
  name: string | null | undefined,
  enabled: boolean,
  city?: string | null,
): LivePhotoCacheEntry {
  const [entry, setEntry] = useState<LivePhotoCacheEntry>(() =>
    enabled && name ? (livePhotoCache.get(normalizePhotoKey(name)) ?? { url: null, source: null }) : { url: null, source: null },
  );

  useEffect(() => {
    if (!enabled || !name || typeof window === 'undefined') {
      setEntry({ url: null, source: null });
      return;
    }
    const key = normalizePhotoKey(name);
    const cached = livePhotoCache.get(key);
    if (cached) {
      setEntry(cached);
      return;
    }
    let alive = true;
    void fetchLiveVenuePhoto(name, city).then((res) => {
      if (alive) setEntry(res);
    });
    return () => {
      alive = false;
    };
  }, [enabled, name, city]);

  return entry;
}

export interface VenuePhotoInput {
  name?: string | null;
  address?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  external_id?: string | null;
  brand_key?: string | null;
  /** Cho tầng ảnh minh hoạ theo món (đoán món từ tên, `cuisine`, `kind`). */
  category?: PlaceCategory | null;
  cuisine?: string | null;
  kind?: string | null;
}

/**
 * Unified 4-tier real venue photo resolver for PlaceDetail, FocusDiscussionPanel, and CalendarItemPopover:
 * 1. Curated venue photos
 * 2. Open Wikimedia/OSM photos by external_id
 * 3. Brand photo (matched by brand_key OR venue name!)
 * 3b. Ảnh minh hoạ theo món/loại quán (`dishes/`, source = 'Illustration'): có tầng này thì KHÔNG tra trực tiếp
 * 4. Live backend Wikimedia/Wikipedia venue photo lookup (cached on both BE & FE)
 */
export function useVenuePhoto(
  venue: VenuePhotoInput | null | undefined,
  city?: string | null,
): { src: string | null; source: string | null } {
  const [curatedData, setCuratedData] = useState<CuratedData | null>(() => curatedLoaded());
  const brandData = useBrandData(Boolean(venue?.name || venue?.brand_key));
  const dishData = useDishData(Boolean(venue?.name));
  const [livePhoto, setLivePhoto] = useState<LivePhotoCacheEntry | null>(() =>
    venue?.name ? (livePhotoCache.get(normalizePhotoKey(venue.name)) ?? null) : null,
  );

  useEffect(() => {
    if (curatedData) return;
    let alive = true;
    loadCurated()
      .then((d) => {
        if (alive) setCuratedData(d);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [curatedData]);

  const staticPhoto = useMemo(() => {
    if (!venue) return null;
    const curated = findCurated(
      {
        name: venue.name || '',
        external_id: venue.external_id ?? null,
        latitude: venue.latitude ?? null,
        longitude: venue.longitude ?? null,
      },
      curatedData,
    );
    const own = curated ? curatedPhotos(curated, curatedData)[0]?.src : null;
    if (own) return { src: own, source: 'Curated' };

    const open = openPhotos(curated?.external_id || venue.external_id, curatedData)[0]?.src;
    if (open) return { src: open, source: 'Wikimedia Commons' };

    const byKey = brandPhoto(venue.brand_key, brandData);
    if (byKey?.src) return { src: byKey.src, source: byKey.name };

    const byName = brandPhoto(matchBrandKeyByName(venue.name, brandData), brandData);
    if (byName?.src) return { src: byName.src, source: byName.name };

    const dish = dishPhoto(venue, dishData);
    if (dish) return { src: dish.src, source: 'Illustration' };

    return null;
  }, [venue, curatedData, brandData, dishData]);

  useEffect(() => {
    if (staticPhoto || !venue?.name || typeof window === 'undefined') {
      return;
    }
    const key = normalizePhotoKey(venue.name);
    const cached = livePhotoCache.get(key);
    if (cached) {
      setLivePhoto(cached);
      return;
    }
    let alive = true;
    void fetchLiveVenuePhoto(venue.name, city).then((res) => {
      if (alive) setLivePhoto(res);
    });
    return () => {
      alive = false;
    };
  }, [staticPhoto, venue?.name, city]);

  if (staticPhoto) return staticPhoto;
  if (livePhoto?.url) return { src: livePhoto.url, source: livePhoto.source };
  return { src: null, source: null };
}
