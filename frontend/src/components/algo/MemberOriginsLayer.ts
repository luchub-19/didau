// Group map layer for friends sharing approximate neighborhood (AREA ~1.5 km).
// Renders soft dashed circles WITHOUT permanent text labels so the map stays clean;
// clicking a circle highlights it and displays a compact popup with member name(s).
// Exact-mode friends and currentMember render as circular avatar markers in MemberOriginMarkers.
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl';
import { ROOM_PLACES_LAYER } from '../map/RoomPlacesLayer';
import { circlePolygon } from '../../room/groupCenter';
import type { Member, Place, SelfMember } from '../../types';

export const MEMBER_ORIGINS_SOURCE = 'member-origins';
export const MEMBER_ORIGINS_AREA_FILL = 'member-origins-area-fill';
export const MEMBER_ORIGINS_AREA_LINE = 'member-origins-area-line';

export const MEMBER_AREA_RADIUS_KM = 1.5;

const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };

export interface ExactMemberPoint {
  id: string;
  nickname: string;
  avatarUrl: string | null;
  lat: number;
  lng: number;
  isSelf: boolean;
}

/** Pure helper: collects AREA-mode circles for other active members (never draws self or HIDDEN). */
export function buildMemberOriginFeatures(
  members: readonly Member[],
  currentMemberId: string | null,
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];

  for (const m of members) {
    if (m.id === currentMemberId || m.is_active === false) continue;
    if (!m.has_origin) continue;
    if (m.public_origin_lat == null || m.public_origin_lng == null) continue;
    if (m.origin_visibility !== 'AREA') continue;

    const poly = circlePolygon(
      { lat: m.public_origin_lat, lng: m.public_origin_lng },
      MEMBER_AREA_RADIUS_KM,
    );
    features.push({
      type: 'Feature',
      geometry: poly.geometry,
      properties: { kind: 'area', memberId: m.id, nickname: m.nickname },
    });
  }

  return { type: 'FeatureCollection', features };
}

/** Pure helper: collects avatar markers for self (if origin set) + friends in EXACT mode. */
export function collectExactMemberMarkers(
  members: readonly Member[],
  currentMember: SelfMember | null,
): ExactMemberPoint[] {
  const out: ExactMemberPoint[] = [];

  for (const m of members) {
    if (m.id === currentMember?.id || m.is_active === false) continue;
    if (!m.has_origin || m.origin_visibility !== 'EXACT') continue;
    if (m.public_origin_lat == null || m.public_origin_lng == null) continue;
    out.push({
      id: m.id,
      nickname: m.nickname,
      avatarUrl: m.avatar_url ?? null,
      lat: m.public_origin_lat,
      lng: m.public_origin_lng,
      isSelf: false,
    });
  }

  // Put self last so own avatar renders on top if overlapping
  if (currentMember && currentMember.origin_lat != null && currentMember.origin_lng != null) {
    out.push({
      id: currentMember.id,
      nickname: currentMember.nickname,
      avatarUrl: currentMember.avatar_url ?? null,
      lat: currentMember.origin_lat,
      lng: currentMember.origin_lng,
      isSelf: true,
    });
  }

  return out;
}

/** Pure helper: collects all coordinates to fit the whole visible group + room places on screen. */
export function collectGroupFitPoints(
  members: readonly Member[],
  currentMember: SelfMember | null,
  places: readonly Place[],
): [number, number][] {
  const pts: [number, number][] = [];

  if (currentMember && currentMember.origin_lat != null && currentMember.origin_lng != null) {
    pts.push([currentMember.origin_lng, currentMember.origin_lat]);
  }

  for (const m of members) {
    if (m.id === currentMember?.id || m.is_active === false || !m.has_origin) continue;
    if (m.public_origin_lat == null || m.public_origin_lng == null) continue;
    if (m.origin_visibility === 'EXACT') {
      pts.push([m.public_origin_lng, m.public_origin_lat]);
    } else if (m.origin_visibility === 'AREA') {
      // Include bounding extremes of the 1.5 km circle so the full ring stays visible
      const dLat = MEMBER_AREA_RADIUS_KM / 111.32;
      const dLng =
        MEMBER_AREA_RADIUS_KM / (111.32 * Math.max(0.2, Math.cos((m.public_origin_lat * Math.PI) / 180)));
      pts.push(
        [m.public_origin_lng, m.public_origin_lat + dLat],
        [m.public_origin_lng, m.public_origin_lat - dLat],
        [m.public_origin_lng + dLng, m.public_origin_lat],
        [m.public_origin_lng - dLng, m.public_origin_lat],
      );
    }
  }

  for (const p of places) {
    if (p.latitude != null && p.longitude != null) {
      pts.push([p.longitude, p.latitude]);
    }
  }

  return pts;
}

function removeLayerAndSource(map: MapLibreMap): void {
  for (const id of [MEMBER_ORIGINS_AREA_LINE, MEMBER_ORIGINS_AREA_FILL]) {
    if (map.getLayer(id)) map.removeLayer(id);
  }
  if (map.getSource(MEMBER_ORIGINS_SOURCE)) map.removeSource(MEMBER_ORIGINS_SOURCE);
}

/** Sync AREA circles onto the map with optional active highlight; removes layers when empty. */
export function syncMemberOrigins(
  map: MapLibreMap,
  members: readonly Member[],
  currentMemberId: string | null,
  activeMemberIds: readonly string[] = [],
): void {
  const data = buildMemberOriginFeatures(members, currentMemberId);
  if (data.features.length === 0) {
    removeLayerAndSource(map);
    return;
  }

  const existing = map.getSource(MEMBER_ORIGINS_SOURCE) as GeoJSONSource | undefined;
  if (existing) {
    existing.setData(data);
  } else {
    map.addSource(MEMBER_ORIGINS_SOURCE, { type: 'geojson', data: EMPTY });
    (map.getSource(MEMBER_ORIGINS_SOURCE) as GeoJSONSource).setData(data);
  }

  const before = map.getLayer(ROOM_PLACES_LAYER) ? ROOM_PLACES_LAYER : undefined;
  const activeExpr: import('maplibre-gl').ExpressionSpecification =
    activeMemberIds.length > 0
      ? ['in', ['get', 'memberId'], ['literal', [...activeMemberIds]]]
      : ['literal', false];

  if (!map.getLayer(MEMBER_ORIGINS_AREA_FILL)) {
    map.addLayer(
      {
        id: MEMBER_ORIGINS_AREA_FILL,
        type: 'fill',
        source: MEMBER_ORIGINS_SOURCE,
        paint: {
          'fill-color': '#6366F1',
          'fill-opacity': ['case', activeExpr, 0.2, 0.09],
        },
      },
      before,
    );
  } else {
    map.setPaintProperty(MEMBER_ORIGINS_AREA_FILL, 'fill-opacity', ['case', activeExpr, 0.2, 0.09]);
  }

  if (!map.getLayer(MEMBER_ORIGINS_AREA_LINE)) {
    map.addLayer(
      {
        id: MEMBER_ORIGINS_AREA_LINE,
        type: 'line',
        source: MEMBER_ORIGINS_SOURCE,
        paint: {
          'line-color': '#6366F1',
          'line-width': ['case', activeExpr, 2.2, 1.5],
          'line-opacity': ['case', activeExpr, 0.9, 0.5],
          'line-dasharray': [2, 2],
        },
      },
      before,
    );
  } else {
    map.setPaintProperty(MEMBER_ORIGINS_AREA_LINE, 'line-width', ['case', activeExpr, 2.2, 1.5]);
    map.setPaintProperty(MEMBER_ORIGINS_AREA_LINE, 'line-opacity', ['case', activeExpr, 0.9, 0.5]);
  }
}
