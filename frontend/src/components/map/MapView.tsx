import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { CITY_CENTER, FALLBACK_MAP_STYLE, MAP_STYLE_URL } from '../../config';
import { useMapStore } from '../../store/useMapStore';
import { usePlaceStore } from '../../store/usePlaceStore';
import { useScheduleStore } from '../../store/useScheduleStore';
import type { Place, Poi, Room, SelfMember } from '../../types';
import {
  attachNationwidePoiSync,
  highlightPoi,
  installPoiLayer,
  setRoomExcluded,
  updatePoiLayerTheme,
} from './PoiLayer';
import {
  ROOM_PLACES_LAYER,
  installRoomPlacesLayer,
  updateRoomPlacesLayerTheme,
  updateRoomPlacesSource,
} from './RoomPlacesLayer';
import { getCssColor } from './PoiLayer';
import { installRouteLayer, updateRouteLayerTheme, updateRouteSource } from './RouteLayer';
import { applyBasemapTheme } from './basemapTheme';
import { useTheme } from '../../theme/useTheme';
import { registerMapFlyer } from './flyToPlace';
import { OriginPin } from './OriginPin';
import { PinPickOverlay } from './PinPickOverlay';
import { usePinPickStore } from '../../store/usePinPickStore';
import { MapSearchBox } from './MapSearchBox';
import { GroupCenterWidget } from '../algo/GroupCenterWidget';
import { syncCenterRadius } from '../algo/CenterRadiusLayer';
import { collectGroupFitPoints } from '../algo/MemberOriginsLayer';
import { MemberOriginMarkers } from '../algo/MemberOriginMarkers';
import { buildRouteFeatures, syncAlgoRoutes } from '../algo/RouteLayer';
import { useAlgoRoutes } from '../algo/useAlgoRoutes';
import { OriginSetting } from '../algo/OriginSetting';
import { searchCenter } from '../../room/origin';
import { useRoomStore } from '../../store/useRoomStore';
import { formatMinutes } from '../../i18n/format';
import { useAlgoStore } from '../../store/useAlgoStore';
import { CENTER_RADIUS_KM, centerVisible } from '../../room/groupCenter';
import { formatDistance } from '../../i18n/format';
import { useLanguage } from '../../i18n/useLanguage';
import { PlaceDetail } from '../places/PlaceDetail';
import { useWorkspaceLayout } from '../shell/workspace';
import { usePlaceUrlSync } from '../shell/useRoomTab';
import { Button, EmptyState, Skeleton, toast } from '../ui';
import { MapPin, Moped, Users, WarningCircle } from '../ui/Icon';

/** Ghi công dữ liệu quán (Overture Maps Places, CDLA-Permissive-2.0) — tên riêng, không dịch. */
const POI_ATTRIBUTION = '© <a href="https://overturemaps.org" target="_blank" rel="noopener">Overture Maps Foundation</a>';

export interface MapViewProps {
  room: Room;
  places: Place[];
  isHost: boolean;
  isVotingDisabled?: boolean;
  /** Host keo ghim diem hen xong: goi `PATCH /rooms/{id}`. */
  onOriginChange: (lat: number, lng: number) => void;
  /** Ô tìm kiếm nổi trên bản đồ; giai đoạn ① đã có ô tìm kiếm lớn ở cột trái nên ẩn (T-72). */
  showSearch?: boolean;
}

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}

export function MapView({
  room,
  places,
  isHost,
  isVotingDisabled = false,
  showSearch = true,
  onOriginChange,
}: MapViewProps) {
  const { t } = useTranslation();
  const { resolvedTheme } = useTheme();
  const resolvedThemeRef = useRef(resolvedTheme);
  resolvedThemeRef.current = resolvedTheme;
  const containerRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const poisById = useMapStore((s) => s.poisById);
  const selection = useMapStore((s) => s.selection);
  const isLoading = useMapStore((s) => s.isLoading);
  const selectPoi = useMapStore((s) => s.selectPoi);
  const selectPlace = useMapStore((s) => s.selectPlace);
  const placesLoading = usePlaceStore((s) => s.isLoading);
  const layout = useWorkspaceLayout();
  const { lang } = useLanguage();
  const currentMember = useRoomStore((s) => s.currentMember) as SelfMember | null;
  const members = useRoomStore((s) => s.members);
  const groupCenter = useAlgoStore((s) => s.groupCenter);
  const showRadius = useAlgoStore((s) => s.showRadius);
  const radiusCenter = showRadius && centerVisible(groupCenter) ? groupCenter.center : null;
  // T-96: đường của mình tới quán đề xuất + đường giữa các mục lịch (CR-15 mục 37/38)
  const algoRoutes = useAlgoRoutes(room.id);
  const [originOpen, setOriginOpen] = useState(false);
  // T4.2: đang ghim vị trí quán tự thêm ⇒ ẩn ô tìm (chỗ đó dành cho dòng hướng dẫn ghim)
  const pinActive = usePinPickStore((s) => s.active);

  // ?place=<id> ↔ quán đang mở; Back đóng trang chi tiết trước (T-71)
  usePlaceUrlSync();

  const hasOrigin = room.origin_lat != null && room.origin_lng != null;
  const initialCenter = useRef(
    hasOrigin
      ? { lat: room.origin_lat as number, lng: room.origin_lng as number }
      : (CITY_CENTER[room.city ?? 'HCM'] ?? CITY_CENTER.HCM),
  );

  // Thành phố chốt lúc dựng bản đồ (chọn file GeoJSON quán); đổi thành phố = phòng khác = MapView mới
  const initialCity = useRef(room.city);

  // Khoi tao map dung mot lan. Style vector loi/qua cham -> dung lai bang style raster OSM.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    if (!hasWebGL()) {
      setMapError(t('map.error.webgl'));
      return;
    }

    let disposed = false;
    let instance: MapLibreMap | null = null;
    let debounce: ReturnType<typeof setTimeout>;
    let styleTimeout: ReturnType<typeof setTimeout>;

    const build = (style: string | typeof FALLBACK_MAP_STYLE, isFallback: boolean) => {
      let styleHasLoaded = false;
      const m = new maplibregl.Map({
        container,
        style: style as string,
        center: [initialCenter.current.lng, initialCenter.current.lat],
        zoom: 14,
        // Ghi công dữ liệu quán (CR-17 A): Overture, bên cạnh ghi công OSM/OpenFreeMap của style nền
        attributionControl: { compact: true, customAttribution: POI_ATTRIBUTION },
      });
      instance = m;
      m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

      // Lớp quán đọc GeoJSON tĩnh (T-103) → pan/zoom KHÔNG gọi /pois?bbox. Chỉ tải MỘT lần quanh điểm mở bản đồ
      // để dải "gần bạn" có quán kèm giờ mở cửa/địa chỉ.
      const refresh = () => {
        clearTimeout(debounce);
        debounce = setTimeout(() => {
          const b = m.getBounds();
          void useMapStore.getState().loadBounds({
            minLat: b.getSouth(),
            minLng: b.getWest(),
            maxLat: b.getNorth(),
            maxLng: b.getEast(),
          });
        }, 300);
      };

      const switchToFallback = () => {
        if (disposed || isFallback || styleHasLoaded) return;
        clearTimeout(styleTimeout);
        m.remove();
        build(FALLBACK_MAP_STYLE, true);
      };

      m.on('load', () => {
        styleHasLoaded = true;
        clearTimeout(styleTimeout);
        try {
          // Ẩn POI nền nhóm mình thay thế + 3 lớp symbol quán (T-101); bấm trúng ghim quán của phòng thì nhường
          // Đang ghim vị trí quán tự thêm (T4.2): bấm quán không mở trang chi tiết
          const pinning = () => usePinPickStore.getState().active;
          const initialTheme = resolvedThemeRef.current;
          installPoiLayer(m, (id) => !pinning() && useMapStore.getState().selectPoi(id), {
            yieldTo: [ROOM_PLACES_LAYER],
            city: initialCity.current,
            theme: initialTheme,
          });
          attachNationwidePoiSync(m, initialCity.current);
          installRoomPlacesLayer(m, (id) => !pinning() && useMapStore.getState().selectPlace(id));
          installRouteLayer(m);
          applyBasemapTheme(m, initialTheme);
          updatePoiLayerTheme(m, initialTheme);
        } catch (err) {
          console.error('[MapView] loi dung lop du lieu', err);
        }
        setMapError(null);
        setMap(m);
        setMapReady(true);
        refresh();
      });
      m.on('error', (e) => {
        const err = e.error as (Error & { status?: number }) | undefined;
        console.warn('[MapView] map error', err);
        if (!styleHasLoaded && !m.isStyleLoaded() && !m.loaded()) switchToFallback();
      });
      if (!isFallback) styleTimeout = setTimeout(() => !styleHasLoaded && !m.loaded() && switchToFallback(), 8000);
      else styleTimeout = setTimeout(() => {
        if (!styleHasLoaded && !m.loaded()) setMapError(t('map.error.loadStyle'));
      }, 15000);
    };

    build(MAP_STYLE_URL, false);

    return () => {
      disposed = true;
      clearTimeout(debounce);
      clearTimeout(styleTimeout);
      instance?.remove();
      setMap(null);
      setMapReady(false);
    };
  }, [t]);

  // Tự động đưa khung nhìn bản đồ về khu vực người dùng vừa chia sẻ vị trí (hỗ trợ cả nước).
  const hasAutoCenteredOnOrigin = useRef(false);
  useEffect(() => {
    if (!map || !mapReady || hasAutoCenteredOnOrigin.current) return;
    const lat = currentMember?.origin_lat;
    const lng = currentMember?.origin_lng;
    if (lat == null || lng == null) return;
    hasAutoCenteredOnOrigin.current = true;
    const reduce =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    try {
      map.flyTo({
        center: [lng, lat],
        zoom: 13.5,
        duration: reduce ? 0 : 700,
        essential: true,
      });
    } catch (err) {
      console.warn('[MapView] loi tu dong scale toi vi tri nguoi dung', err);
    }
  }, [map, mapReady, currentMember?.origin_lat, currentMember?.origin_lng]);

  // Khung ban do doi kich thuoc (cot Ke hoach mo/thu, doi giai doan, xoay man hinh, tab mobile hien lai)
  // -> map.resize(). Thay meo dispatchEvent('resize') cu (T-67).
  // ResizeObserver chay sau layout, truoc khi ve: resize() xoa canvas, nen phai redraw() dong bo ngay tai day;
  // de MapLibre tu ve o khung hinh sau thi trong luc cot doi rong ban do nhap nhay trang.
  useEffect(() => {
    if (!map || !mapReady) return;
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      // Khung bi an (display:none) co kich thuoc 0: doi lan hien lai
      if (el.clientWidth === 0 || el.clientHeight === 0) return;
      map.resize();
      map.redraw();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [map, mapReady]);

  // Cho man cong bo quan thang (T-61) bay toi quan: chi khi tab Ban do dang hien
  useEffect(() => {
    if (!map || !mapReady) return;
    return registerMapFlyer({
      isVisible: () => {
        const el = map.getContainer();
        return el.offsetParent !== null && el.clientWidth > 0 && el.clientHeight > 0;
      },
      center: () => {
        const c = map.getCenter();
        return { lat: c.lat, lng: c.lng };
      },
      fly: ({ lng, lat, zoom, pitch, bearingDelta, durationMs, offsetY }) => {
        map.flyTo({
          center: [lng, lat],
          zoom,
          pitch,
          bearing: map.getBearing() + bearingDelta,
          offset: [0, offsetY],
          duration: durationMs,
          essential: true,
        });
      },
    });
  }, [map, mapReady]);

  // Cap nhat mau layer pin/route/basemap tren ban do khi doi theme sang/toi
  useEffect(() => {
    if (!map || !mapReady) return;
    try {
      applyBasemapTheme(map, resolvedTheme);
      updatePoiLayerTheme(map, resolvedTheme);
      updateRoomPlacesLayerTheme(map);
      updateRouteLayerTheme(map);
    } catch (err) {
      console.warn('[MapView] loi cap nhat mau theme cho lop', err);
    }
  }, [map, mapReady, resolvedTheme]);

  // Vòng tròn bán kính quanh tâm nhóm (chỉ khi người dùng bấm "Xem quán gần đây")
  const radiusLat = radiusCenter?.lat;
  const radiusLng = radiusCenter?.lng;
  useEffect(() => {
    if (!map || !mapReady) return;
    try {
      syncCenterRadius(map, radiusLat != null && radiusLng != null ? { lat: radiusLat, lng: radiusLng } : null);
    } catch (err) {
      console.warn('[MapView] loi ve vong tron tam nhom', err);
    }
  }, [map, mapReady, radiusLat, radiusLng, resolvedTheme]);

  const fitPoints = useMemo(
    () => collectGroupFitPoints(members, currentMember, places),
    [members, currentMember, places],
  );

  const fitGroupOnMap = useCallback(() => {
    if (!map || fitPoints.length === 0) return;
    const reduce =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (fitPoints.length === 1) {
      map.flyTo({ center: fitPoints[0], zoom: 14.5, duration: reduce ? 0 : 700, essential: true });
      return;
    }
    const bounds = fitPoints.reduce(
      (b, p) => b.extend(p),
      new maplibregl.LngLatBounds(fitPoints[0], fitPoints[0]),
    );
    const h = map.getContainer().clientHeight;
    map.fitBounds(bounds, {
      padding: { top: 88, left: 48, right: 48, bottom: layout === 'mobile' ? Math.round(h * 0.5) : 72 },
      maxZoom: 15,
      duration: reduce ? 0 : 700,
    });
  }, [map, fitPoints, layout]);

  const scheduleItems = useScheduleStore((s) => s.items);
  const autoPlanPreview = useScheduleStore((s) => s.autoPlanPreview);

  // Đường thật (Valhalla) hoặc nét đứt ước lượng: của mình + giữa các mục lịch
  const algoFeatures = useMemo(
    () => buildRouteFeatures(algoRoutes.mine, algoRoutes.schedule, algoRoutes.chain, algoRoutes.myOrigin),
    [algoRoutes.mine, algoRoutes.schedule, algoRoutes.chain, algoRoutes.myOrigin],
  );
  useEffect(() => {
    if (!map || !mapReady) return;
    try {
      syncAlgoRoutes(map, algoFeatures);
    } catch (err) {
      console.warn('[MapView] loi ve duong di', err);
    }
  }, [map, mapReady, algoFeatures, resolvedTheme]);

  // Đường của mình mới xuất hiện mà nằm ngoài khung nhìn → lia bản đồ một lần cho thấy trọn (§5.4 "luôn hiện").
  // Mỗi chuỗi / quán chỉ lia một lần để không giật bản đồ mỗi khi tải lại đường.
  const fittedRoutes = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!map || !mapReady) return;
    const fitTargets: { key: string; pts: [number, number][] }[] = [];
    if (algoRoutes.chain) {
      fitTargets.push({
        key: algoRoutes.chain.key,
        pts: [
          [algoRoutes.chain.origin.lng, algoRoutes.chain.origin.lat],
          ...algoRoutes.chain.stops.map((s): [number, number] => [s.lng, s.lat]),
        ],
      });
    }
    for (const m of algoRoutes.mine) {
      if (m.origin && m.place) {
        fitTargets.push({
          key: m.routes.place_id,
          pts: [
            [m.origin.lng, m.origin.lat],
            [m.place.lng, m.place.lat],
          ],
        });
      }
    }
    for (const target of fitTargets) {
      if (fittedRoutes.current.has(target.key)) continue;
      fittedRoutes.current.add(target.key);
      const pts = algoFeatures.features
        .filter((f) => f.geometry.type === 'LineString' && String(f.properties?.kind).startsWith('mine'))
        .flatMap((f) => (f.geometry as GeoJSON.LineString).coordinates as [number, number][]);
      pts.push(...target.pts);
      const view = map.getBounds();
      if (pts.every(([lng, lat]) => view.contains([lng, lat]))) continue;
      const bounds = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
      const h = map.getContainer().clientHeight;
      const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      try {
        map.fitBounds(bounds, {
          // Mobile: sheet "Quán" che nửa dưới bản đồ
          padding: { top: 120, left: 48, right: 48, bottom: layout === 'mobile' ? Math.round(h * 0.55) : 72 },
          maxZoom: 15,
          duration: reduce ? 0 : 900,
        });
      } catch (err) {
        console.warn('[MapView] loi lia toi duong cua minh', err);
      }
    }
  }, [map, mapReady, algoRoutes.mine, algoRoutes.chain, algoFeatures, layout]);

  // Tuyen duong theo lich trinh hoac ban xem truoc tu len lich. Lich that da co lop duong o tren (T-96) thi lop
  // thang nay chi con cho ban xem truoc tu xep lich, hoac khi chua tai duoc `schedule/routes`.
  const hasScheduleRoutes = algoRoutes.schedule !== null;
  const routeCoordinates = useMemo<[number, number][]>(() => {
    const placeMap = new Map<string, Place>(places.map((p) => [p.id, p]));
    let orderedIds: string[] = [];

    if (autoPlanPreview?.slots && autoPlanPreview.slots.length > 0) {
      orderedIds = autoPlanPreview.slots.map((s) => s.place_id);
    } else if (scheduleItems.length > 0 && !hasScheduleRoutes) {
      const sorted = [...scheduleItems].sort((a, b) => {
        if (a.day_offset !== b.day_offset) return a.day_offset - b.day_offset;
        return a.order_index - b.order_index;
      });
      orderedIds = sorted.map((s) => s.place_id);
    }

    const coords: [number, number][] = [];
    for (const id of orderedIds) {
      const p = placeMap.get(id);
      if (p && p.latitude != null && p.longitude != null) {
        coords.push([p.longitude, p.latitude]);
      }
    }
    return coords;
  }, [places, scheduleItems, autoPlanPreview, hasScheduleRoutes]);

  // Cap nhat duong tuyen (RouteLayer)
  useEffect(() => {
    if (map && mapReady) updateRouteSource(map, routeCoordinates);
  }, [map, mapReady, routeCoordinates]);

  // POI (tru quan da trong phong) -> lop POI
  const roomExternalIds = useMemo(
    () => new Set(places.map((p) => p.external_id).filter((id): id is string => !!id)),
    [places],
  );
  useEffect(() => {
    if (map && mapReady) setRoomExcluded(map, roomExternalIds);
  }, [map, mapReady, roomExternalIds]);

  // Quan cua phong, cap nhat realtime tu store
  useEffect(() => {
    if (map && mapReady) updateRoomPlacesSource(map, places);
  }, [map, mapReady, places]);

  useEffect(() => {
    if (map && mapReady) highlightPoi(map, selection?.kind === 'poi' ? selection.id : null);
  }, [map, mapReady, selection]);

  // Sáng ghim quán đang mở trang chi tiết: to hơn + viền đậm màu chữ. Chạy lại sau khi đổi theme
  // (updateRoomPlacesLayerTheme đặt lại màu viền).
  const openPlaceId = selection?.kind === 'place' ? selection.id : null;
  useEffect(() => {
    if (!map || !mapReady || !map.getLayer(ROOM_PLACES_LAYER)) return;
    const isOpen: import('maplibre-gl').ExpressionSpecification = ['==', ['get', 'id'], openPlaceId ?? ''];
    try {
      map.setPaintProperty(ROOM_PLACES_LAYER, 'circle-radius', ['case', isOpen, 17, 13]);
      map.setPaintProperty(ROOM_PLACES_LAYER, 'circle-stroke-width', ['case', isOpen, 4, 3]);
      map.setPaintProperty(ROOM_PLACES_LAYER, 'circle-stroke-color', [
        'case',
        isOpen,
        getCssColor('--color-ink', '#1C1917'),
        getCssColor('--color-surface', '#FFFFFF'),
      ]);
    } catch (err) {
      console.warn('[MapView] loi sang ghim quan dang mo', err);
    }
  }, [map, mapReady, openPlaceId, resolvedTheme]);

  // ?place= trỏ tới quán không có (đã xoá, link sai): đóng khi danh sách đã tải xong
  useEffect(() => {
    if (!openPlaceId || placesLoading || places.length === 0) return;
    if (!places.some((p) => p.id === openPlaceId)) selectPlace(null);
  }, [openPlaceId, places, placesLoading, selectPlace]);

  const getCenter = useCallback(() => {
    const c = map?.getCenter();
    return c ? { lat: c.lat, lng: c.lng } : initialCenter.current;
  }, [map]);

  const flyToPoi = useCallback(
    (poi: Poi) => {
      selectPoi(poi.external_id);
      map?.flyTo({ center: [poi.lng, poi.lat], zoom: Math.max(map.getZoom(), 16) });
    },
    [map, selectPoi],
  );

  const selectedPoi = selection?.kind === 'poi' ? poisById[selection.id] : undefined;
  const selectedPlace =
    selection?.kind === 'place' ? places.find((p) => p.id === selection.id) : undefined;

  return (
    // Ban do tran khung cot giua (T-67); khung cha quyet dinh kich thuoc
    <div className="relative h-full w-full overflow-hidden bg-surface-2">
      {/* MapLibre container */}
      <div className="absolute inset-0">
        <div ref={containerRef} className="h-full w-full" data-testid="map-container" />
      </div>

      {/* Trang thai dang tai ban do */}
      {!mapReady && !mapError && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-surface/50 pointer-events-none">
          <Skeleton.Block className="w-full h-full opacity-40" />
          <span className="absolute text-caption font-medium text-ink-3 bg-surface/90 px-3 py-1.5 rounded-full shadow-sm">
            {t('map.loadingPlaces')}
          </span>
        </div>
      )}

      {/* Trang thai loi tai ban do */}
      {mapError && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-surface p-6">
          <EmptyState
            icon={<WarningCircle size={32} className="text-danger" />}
            title={t('map.error.title')}
            description={mapError}
            action={
              <Button variant="secondary" onClick={() => window.location.reload()}>
                {t('common.retry')}
              </Button>
            }
          />
        </div>
      )}

      {/* O tim kiem noi phia tren */}
      {showSearch && !pinActive && (
        <div className="absolute left-3 right-3 top-3 z-10 max-w-md">
          <MapSearchBox
            getCenter={() => searchCenter(room, useRoomStore.getState().currentMember, getCenter())}
            city={room.city}
            onPick={flyToPoi}
          />
        </div>
      )}

      {/* Ghim diem tap trung */}
      <OriginPin
        map={map}
        lat={room.origin_lat}
        lng={room.origin_lng}
        draggable={isHost}
        onChange={onOriginChange}
        onPermissionError={() => toast.error(t('map.onlyHostCanChangeOrigin'))}
      />

      {/* Avatar vi tri thanh vien (EXACT / ban than) + vong khu vuc (AREA) + popup khi click */}
      <MemberOriginMarkers
        map={map}
        mapReady={mapReady}
        members={members}
        currentMember={currentMember}
        resolvedTheme={resolvedTheme}
      />

      {/* Nut thu phong xem toan nhom (dat ngay tren cum +/- goc phai duoi) */}
      {mapReady && fitPoints.length > 0 && !pinActive && !(selectedPoi || selectedPlace) && (
        <button
          type="button"
          onClick={fitGroupOnMap}
          title={t('map.fitGroup')}
          aria-label={t('map.fitGroup')}
          data-testid="map-fit-group"
          className="absolute right-[10px] bottom-[96px] z-10 inline-flex h-[29px] w-[29px] items-center justify-center rounded-[4px] border border-line bg-surface text-ink shadow-float transition-colors hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
        >
          <Users size={15} weight="bold" aria-hidden="true" />
        </button>
      )}

      {/* Widget tam nhom (desktop); tren mobile chip nam o dinh tab Kham pha (GatherPanel) */}
      {layout !== 'mobile' && <GroupCenterWidget variant="map" aboveHostButton={isHost} />}
      {/* Đường của mình (T-96 + T1.4): chuỗi nối tiếp hoặc chú thích nhỏ, hoặc nhắc chia sẻ vị trí */}
      {(algoRoutes.needShare || algoRoutes.chain || algoRoutes.mine.length > 0) && (
        <div
          className={`absolute left-3 z-10 flex max-w-[calc(100%-1.5rem)] flex-col items-start gap-1.5 ${showSearch ? 'top-16' : 'top-3'}`}
          data-testid="map-route-chips"
        >
          {algoRoutes.needShare ? (
            <button
              type="button"
              onClick={() => setOriginOpen(true)}
              data-testid="map-route-share"
              className="inline-flex min-h-11 items-center gap-2 rounded-full border border-line bg-surface px-3 text-label font-semibold text-ink shadow-float hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
            >
              <MapPin size={16} weight="fill" className="text-accent-text" aria-hidden="true" />
              {t('algo.route.share')}
            </button>
          ) : algoRoutes.chain ? (
            (() => {
              const chain = algoRoutes.chain;
              const to = formatMinutes(chain.toMinutes, lang);
              const back = formatMinutes(chain.backMinutes, lang);
              const total = formatMinutes(chain.totalMinutes, lang);
              const aria = t('algo.route.chainAria', {
                stops: chain.stopNames.join(' → '),
                to,
                back,
                total,
              });
              return (
                <p
                  data-testid="map-route-chain"
                  data-estimated={chain.estimated}
                  aria-label={aria}
                  title={aria}
                  className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-full bg-surface/95 px-3 text-caption font-semibold text-ink shadow-float"
                >
                  <Moped size={16} weight="fill" className="shrink-0 text-accent-text" aria-hidden="true" />
                  <span className="truncate">
                    {t(chain.estimated ? 'algo.route.chainEstimated' : 'algo.route.chain', {
                      count: chain.stops.length,
                      total,
                    })}
                  </span>
                </p>
              );
            })()
          ) : (
            algoRoutes.mine.map((m) => {
              const to = formatMinutes(m.routes.to_place.minutes, lang);
              const back = formatMinutes(m.routes.to_home.minutes, lang);
              const estimated = !m.routes.to_place.shape;
              return (
                <p
                  key={m.routes.place_id}
                  data-testid="map-route-mine"
                  data-estimated={estimated}
                  aria-label={t('algo.route.mineAria', { name: m.name, to, back })}
                  className="inline-flex min-h-9 max-w-full items-center gap-2 rounded-full bg-surface/95 px-3 text-caption font-semibold text-ink shadow-float"
                >
                  <Moped size={16} weight="fill" className="shrink-0 text-accent-text" aria-hidden="true" />
                  <span className="truncate">
                    {t(estimated ? 'algo.route.mineEstimated' : 'algo.route.mine', { to, back })}
                  </span>
                </p>
              );
            })
          )}
        </div>
      )}
      {algoRoutes.schedule && algoRoutes.schedule.legs.length > 0 && (
        <span className="sr-only" role="status">
          {t('algo.route.scheduleAria', { count: algoRoutes.schedule.legs.length })}
        </span>
      )}
      <OriginSetting room={room} isOpen={originOpen} onClose={() => setOriginOpen(false)} />

      {radiusCenter && (
        <span className="sr-only" role="status">
          {t('algo.center.radiusAria', { radius: formatDistance(CENTER_RADIUS_KM, lang) })}
        </span>
      )}

      {isLoading && (
        <span className="absolute right-3 top-16 z-10 rounded-full bg-surface/90 border border-line px-2.5 py-1 text-caption text-ink-3 shadow-float">
          {t('map.loadingPlaces')}
        </span>
      )}

      {/* Trang chi tiết quán (T-71): ≥1024 panel nổi bên phải bản đồ rộng --ws-detail (500/440px);
          <1024 toàn màn (portal), vuốt xuống đóng. Chỉ một bản được mount để Esc/focus không trùng. */}
      {(selectedPoi || selectedPlace) &&
        (layout !== 'mobile' ? (
          <div
            className="absolute top-3 right-3 bottom-3 z-content flex"
            style={{ width: 'min(var(--ws-detail), calc(100% - 24px))' }}
          >
            <PlaceDetail
              variant="panel"
              room={room}
              poi={selectedPoi}
              place={selectedPlace}
              onClose={() => {
                selectPoi(null);
                selectPlace(null);
              }}
              isVotingDisabled={isVotingDisabled}
            />
          </div>
        ) : (
          <PlaceDetail
            variant="screen"
            room={room}
            poi={selectedPoi}
            place={selectedPlace}
            onClose={() => {
              selectPoi(null);
              selectPlace(null);
            }}
            isVotingDisabled={isVotingDisabled}
          />
        ))}

      <PinPickOverlay map={map} mapError={mapError != null} />

      <span className="sr-only">
        {t('map.attribution')}
      </span>
    </div>
  );
}

export default MapView;
