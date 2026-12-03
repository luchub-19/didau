import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import type { ResolvedTheme } from '../../theme/useTheme';

type LayerSpec = StyleSpecification['layers'][number];

const BASEMAP_SOURCES = new Set(['openmaptiles', 'ne2_shaded', 'osm']);
const PATTERN_SPRITE_LAYERS = new Set(['landcover_wetland', 'road_area_pattern']);

/** Deep Cool Slate dark palette matching Tripper's dark UI tokens (`--color-bg: #0F172A`). */
export const DARK_BASEMAP = {
  background: '#0F172A',
  water: '#152A42',
  waterway: '#1E3A5F',
  park: '#162B24',
  parkOutline: '#1E3A2F',
  green: '#182E26',
  hospital: '#2B1C24',
  school: '#24231C',
  cemetery: '#192622',
  sand: '#26231C',
  residential: '#141D2E',
  landuseDefault: '#182232',
  aerowayFill: '#1B2333',
  aerowayLine: '#334155',
  buildingFill: '#1A2436',
  buildingOutline: '#273549',
  building3d: '#1E293B',
  boundaryMinor: '#334155',
  boundaryMajor: '#475569',
  roadCasing: '#0B1120',
  rail: '#334155',
  roadMotorway: '#475569',
  roadPrimary: '#3B495E',
  roadSecondary: '#2F3C50',
  roadMinor: '#243042',
  labelWater: '#60A5FA',
  labelTransit: '#93C5FD',
  labelMuted: '#94A3B8',
  labelPrimary: '#CBD5E1',
  labelStrong: '#F1F5F9',
  labelHalo: '#0F172A',
} as const;

export function isBasemapLayer(layer: LayerSpec): boolean {
  if (layer.type === 'background') return true;
  if ('source' in layer && typeof layer.source === 'string') {
    return BASEMAP_SOURCES.has(layer.source);
  }
  return false;
}

/** Pure mapping returning paint overrides for a basemap layer in dark mode (null = no override needed). */
export function darkPaintForLayer(layer: LayerSpec): Record<string, unknown> | null {
  if (!isBasemapLayer(layer)) return null;
  const id = layer.id;
  const src = 'source-layer' in layer ? layer['source-layer'] : undefined;

  if (layer.type === 'background') {
    return { 'background-color': DARK_BASEMAP.background };
  }

  if (layer.type === 'raster') {
    if (id === 'osm' || id === 'osm-dark') return null;
    return {
      'raster-brightness-max': 0.22,
      'raster-contrast': 0.15,
      'raster-opacity': 0.3,
    };
  }

  if (PATTERN_SPRITE_LAYERS.has(id)) {
    return { 'fill-opacity': 0 };
  }

  if (src === 'water') {
    return layer.type === 'fill' ? { 'fill-color': DARK_BASEMAP.water } : null;
  }

  if (src === 'waterway' && layer.type === 'line') {
    return { 'line-color': DARK_BASEMAP.waterway };
  }

  if (src === 'park') {
    if (layer.type === 'line') return { 'line-color': DARK_BASEMAP.parkOutline };
    if (layer.type === 'fill') {
      return { 'fill-color': DARK_BASEMAP.park, 'fill-outline-color': DARK_BASEMAP.parkOutline };
    }
  }

  if (src === 'landcover' || src === 'landuse') {
    if (layer.type !== 'fill') return null;
    if (id === 'landcover_wood' || id === 'landcover_grass' || id === 'landuse_pitch' || id === 'landuse_track') {
      return { 'fill-color': DARK_BASEMAP.green };
    }
    if (id === 'landuse_hospital') return { 'fill-color': DARK_BASEMAP.hospital };
    if (id === 'landuse_school') return { 'fill-color': DARK_BASEMAP.school };
    if (id === 'landuse_cemetery') return { 'fill-color': DARK_BASEMAP.cemetery };
    if (id === 'landcover_sand') return { 'fill-color': DARK_BASEMAP.sand };
    if (id === 'landuse_residential') return { 'fill-color': DARK_BASEMAP.residential };
    return { 'fill-color': DARK_BASEMAP.landuseDefault };
  }

  if (src === 'aeroway') {
    if (layer.type === 'fill') return { 'fill-color': DARK_BASEMAP.aerowayFill };
    if (layer.type === 'line') return { 'line-color': DARK_BASEMAP.aerowayLine };
  }

  if (src === 'building') {
    if (layer.type === 'fill') {
      return { 'fill-color': DARK_BASEMAP.buildingFill, 'fill-outline-color': DARK_BASEMAP.buildingOutline };
    }
    if (layer.type === 'fill-extrusion') {
      return { 'fill-extrusion-color': DARK_BASEMAP.building3d, 'fill-extrusion-opacity': 0.85 };
    }
  }

  if (src === 'boundary' && layer.type === 'line') {
    return {
      'line-color': id === 'boundary_3' ? DARK_BASEMAP.boundaryMinor : DARK_BASEMAP.boundaryMajor,
    };
  }

  if (src === 'transportation' && layer.type === 'line') {
    if (id.includes('casing')) return { 'line-color': DARK_BASEMAP.roadCasing };
    if (id.includes('rail')) return { 'line-color': DARK_BASEMAP.rail };
    if (id.includes('motorway')) return { 'line-color': DARK_BASEMAP.roadMotorway };
    if (id.includes('trunk') || id.includes('primary') || id.includes('link')) {
      return { 'line-color': DARK_BASEMAP.roadPrimary };
    }
    if (id.includes('secondary') || id.includes('tertiary')) {
      return { 'line-color': DARK_BASEMAP.roadSecondary };
    }
    return { 'line-color': DARK_BASEMAP.roadMinor };
  }

  if (layer.type === 'symbol') {
    if (src === 'waterway' || src === 'water_name') {
      return { 'text-color': DARK_BASEMAP.labelWater, 'text-halo-color': DARK_BASEMAP.labelHalo };
    }
    if (src === 'poi' || src === 'aerodrome_label') {
      return {
        'text-color': id === 'poi_transit' ? DARK_BASEMAP.labelTransit : DARK_BASEMAP.labelMuted,
        'text-halo-color': DARK_BASEMAP.labelHalo,
      };
    }
    if (src === 'transportation_name' && id.startsWith('highway-name-')) {
      return {
        'text-color': id.includes('major') ? DARK_BASEMAP.labelPrimary : DARK_BASEMAP.labelMuted,
        'text-halo-color': DARK_BASEMAP.labelHalo,
        'text-halo-width': 1.2,
      };
    }
    if (src === 'place') {
      const strong = id.includes('city') || id.includes('country');
      return {
        'text-color': strong ? DARK_BASEMAP.labelStrong : DARK_BASEMAP.labelPrimary,
        'text-halo-color': DARK_BASEMAP.labelHalo,
      };
    }
  }

  return null;
}

const lightSnapshots = new WeakMap<MapLibreMap, Map<string, Record<string, unknown>>>();

/**
 * Apply light or dark theme to basemap layers in-place while leaving Tripper custom layers untouched.
 * Original light paint values are snapshotted once so switching back to light restores exact parity.
 */
export function applyBasemapTheme(map: MapLibreMap, theme: ResolvedTheme): void {
  // Fallback raster style: swap cleanly between light OSM and Carto Dark Matter tiles
  if (map.getLayer('osm') && map.getLayer('osm-dark')) {
    try {
      map.setLayoutProperty('osm', 'visibility', theme === 'dark' ? 'none' : 'visible');
      map.setLayoutProperty('osm-dark', 'visibility', theme === 'dark' ? 'visible' : 'none');
    } catch {
      // Ignore layout toggle errors on minimal mocks
    }
  }

  const layers = map.getStyle()?.layers;
  if (!layers) return;

  let snapshot = lightSnapshots.get(map);

  if (theme === 'light') {
    if (!snapshot) return; // Never switched to dark; preserve 100% untouched light basemap.
    for (const [layerId, props] of snapshot.entries()) {
      if (!map.getLayer(layerId)) continue;
      for (const [prop, origVal] of Object.entries(props)) {
        try {
          map.setPaintProperty(layerId, prop, origVal);
        } catch {
          // Ignore unsupported property on fallback/test mocks
        }
      }
    }
    return;
  }

  if (!snapshot) {
    snapshot = new Map<string, Record<string, unknown>>();
    lightSnapshots.set(map, snapshot);
  }

  for (const layer of layers) {
    const overrides = darkPaintForLayer(layer);
    if (!overrides) continue;
    if (!map.getLayer(layer.id)) continue;

    let saved = snapshot.get(layer.id);
    if (!saved) {
      saved = {};
      for (const prop of Object.keys(overrides)) {
        try {
          saved[prop] = map.getPaintProperty(layer.id, prop);
        } catch {
          saved[prop] = undefined;
        }
      }
      snapshot.set(layer.id, saved);
    }

    for (const [prop, darkVal] of Object.entries(overrides)) {
      try {
        map.setPaintProperty(layer.id, prop, darkVal);
      } catch {
        // Ignore unsupported property on fallback/test mocks
      }
    }
  }
}
