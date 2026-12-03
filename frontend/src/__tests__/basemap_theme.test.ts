import { describe, it, expect, vi } from 'vitest';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { applyBasemapTheme, DARK_BASEMAP, darkPaintForLayer } from '../components/map/basemapTheme';
import {
  POI_BRAND_LAYER,
  POI_ICON_LAYER,
  POI_SELECTED_LAYER,
  updatePoiLayerTheme,
} from '../components/map/PoiLayer';

function createFakeMap(
  layers: Array<{ id: string; type: string; source?: string; 'source-layer'?: string; paint?: Record<string, unknown> }>,
  opts: { styleLoaded?: boolean } = {},
) {
  const paints = new Map<string, Record<string, unknown>>();
  const layouts = new Map<string, Record<string, unknown>>();
  for (const l of layers) {
    paints.set(l.id, { ...(l.paint ?? {}) });
    layouts.set(l.id, {});
  }
  const calls: Array<{ layerId: string; prop: string; val: unknown }> = [];

  const map = {
    isStyleLoaded: () => opts.styleLoaded ?? true,
    getStyle: () => ({ layers }),
    getLayer: (id: string) => layers.find((l) => l.id === id),
    getPaintProperty: (id: string, prop: string) => paints.get(id)?.[prop],
    setPaintProperty: vi.fn((id: string, prop: string, val: unknown) => {
      calls.push({ layerId: id, prop, val });
      const cur = paints.get(id);
      if (cur) {
        if (val === undefined) delete cur[prop];
        else cur[prop] = val;
      }
    }),
    setLayoutProperty: vi.fn((id: string, prop: string, val: unknown) => {
      const cur = layouts.get(id);
      if (cur) cur[prop] = val;
    }),
  } as unknown as MapLibreMap;

  return { map, paints, layouts, calls };
}

describe('basemapTheme: dark mode & exact light mode parity', () => {
  const sampleLayers = [
    { id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } },
    { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': 'rgb(158,189,255)' } },
    { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': '#d8e8c8', 'fill-outline-color': 'rgba(95, 208, 100, 1)' } },
    { id: 'landcover_wetland', type: 'fill', source: 'openmaptiles', 'source-layer': 'landcover', paint: { 'fill-opacity': 0.8 } },
    { id: 'road_minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#fff' } },
    { id: 'road_motorway', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#fc8' } },
    { id: 'road_minor_casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#cfcdca' } },
    { id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building', paint: { 'fill-extrusion-color': 'hsl(35,8%,85%)', 'fill-extrusion-opacity': 0.8 } },
    { id: 'highway-name-minor', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', paint: { 'text-color': '#666' } },
    { id: 'label_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place', paint: { 'text-color': '#000', 'text-halo-color': '#fff' } },
    // Custom Tripper overlays that must NEVER be altered by applyBasemapTheme
    { id: 'room-places-circles', type: 'circle', source: 'room-places', paint: { 'circle-color': '#0D9488' } },
    { id: 'algo-routes-line', type: 'line', source: 'algo-routes', paint: { 'line-color': '#0D9488' } },
    { id: 'member-origins-area-fill', type: 'fill', source: 'member-origins', paint: { 'fill-color': '#6366F1' } },
  ];

  it('does not touch any layers if started directly in light mode', () => {
    const { map, calls } = createFakeMap(sampleLayers);
    applyBasemapTheme(map, 'light');
    expect(calls).toHaveLength(0);
  });

  it('applies calibrated dark colors to basemap layers without touching Tripper overlays', () => {
    const { map, paints } = createFakeMap(sampleLayers);
    applyBasemapTheme(map, 'dark');

    expect(paints.get('background')?.['background-color']).toBe(DARK_BASEMAP.background);
    expect(paints.get('water')?.['fill-color']).toBe(DARK_BASEMAP.water);
    expect(paints.get('park')?.['fill-color']).toBe(DARK_BASEMAP.park);
    expect(paints.get('landcover_wetland')?.['fill-opacity']).toBe(0);
    expect(paints.get('road_minor')?.['line-color']).toBe(DARK_BASEMAP.roadMinor);
    expect(paints.get('road_motorway')?.['line-color']).toBe(DARK_BASEMAP.roadMotorway);
    expect(paints.get('road_minor_casing')?.['line-color']).toBe(DARK_BASEMAP.roadCasing);
    expect(paints.get('building-3d')?.['fill-extrusion-color']).toBe(DARK_BASEMAP.building3d);
    expect(paints.get('highway-name-minor')?.['text-color']).toBe(DARK_BASEMAP.labelMuted);
    expect(paints.get('highway-name-minor')?.['text-halo-color']).toBe(DARK_BASEMAP.labelHalo);
    expect(paints.get('label_city')?.['text-color']).toBe(DARK_BASEMAP.labelStrong);

    // Overlays remain completely untouched
    expect(paints.get('room-places-circles')?.['circle-color']).toBe('#0D9488');
    expect(paints.get('algo-routes-line')?.['line-color']).toBe('#0D9488');
    expect(paints.get('member-origins-area-fill')?.['fill-color']).toBe('#6366F1');
  });

  it('restores exact original light paints after dark -> light switch', () => {
    const { map, paints } = createFakeMap(sampleLayers);
    applyBasemapTheme(map, 'dark');
    applyBasemapTheme(map, 'light');

    expect(paints.get('background')?.['background-color']).toBe('#f8f4f0');
    expect(paints.get('water')?.['fill-color']).toBe('rgb(158,189,255)');
    expect(paints.get('park')?.['fill-color']).toBe('#d8e8c8');
    expect(paints.get('landcover_wetland')?.['fill-opacity']).toBe(0.8);
    expect(paints.get('road_minor')?.['line-color']).toBe('#fff');
    expect(paints.get('road_motorway')?.['line-color']).toBe('#fc8');
    expect(paints.get('road_minor_casing')?.['line-color']).toBe('#cfcdca');
    expect(paints.get('building-3d')?.['fill-extrusion-color']).toBe('hsl(35,8%,85%)');
    expect(paints.get('highway-name-minor')?.['text-color']).toBe('#666');
    expect(paints.get('highway-name-minor')?.['text-halo-color']).toBeUndefined();
    expect(paints.get('label_city')?.['text-color']).toBe('#000');
    expect(paints.get('label_city')?.['text-halo-color']).toBe('#fff');
  });

  it('toggles osm and osm-dark fallback raster layers cleanly without muddying light OSM tiles', () => {
    expect(darkPaintForLayer({ id: 'osm', type: 'raster', source: 'osm' })).toBeNull();
    const { map, layouts } = createFakeMap([
      { id: 'osm', type: 'raster', source: 'osm' },
      { id: 'osm-dark', type: 'raster', source: 'osm-dark' },
    ]);
    applyBasemapTheme(map, 'dark');
    expect(layouts.get('osm')?.visibility).toBe('none');
    expect(layouts.get('osm-dark')?.visibility).toBe('visible');

    applyBasemapTheme(map, 'light');
    expect(layouts.get('osm')?.visibility).toBe('visible');
    expect(layouts.get('osm-dark')?.visibility).toBe('none');
  });

  it('updatePoiLayerTheme switches POI label text halo even while GeoJSON is loading (isStyleLoaded=false)', () => {
    const { map, paints } = createFakeMap(
      [
        { id: POI_ICON_LAYER, type: 'symbol', source: 'pois', paint: { 'text-color': '#C2410C', 'text-halo-color': '#FFFFFF' } },
        { id: POI_BRAND_LAYER, type: 'symbol', source: 'pois', paint: { 'text-color': '#C2410C', 'text-halo-color': '#FFFFFF' } },
        { id: POI_SELECTED_LAYER, type: 'symbol', source: 'pois', paint: { 'text-color': '#C2410C', 'text-halo-color': '#FFFFFF' } },
      ],
      { styleLoaded: false },
    );

    updatePoiLayerTheme(map, 'dark');
    expect(paints.get(POI_ICON_LAYER)?.['text-halo-color']).toBe('#0F172A');
    expect(paints.get(POI_BRAND_LAYER)?.['text-halo-color']).toBe('#0F172A');
    expect(paints.get(POI_SELECTED_LAYER)?.['text-halo-color']).toBe('#0F172A');

    updatePoiLayerTheme(map, 'light');
    expect(paints.get(POI_ICON_LAYER)?.['text-halo-color']).toBe('#FFFFFF');
    expect(paints.get(POI_BRAND_LAYER)?.['text-halo-color']).toBe('#FFFFFF');
    expect(paints.get(POI_SELECTED_LAYER)?.['text-halo-color']).toBe('#FFFFFF');
  });
});
