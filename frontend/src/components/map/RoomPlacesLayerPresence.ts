// Lớp hiện diện trên bản đồ phòng (CR-08, T-63): avatar người đang xem trên ghim quán (đã tắt con trỏ chuột bạn bè).
import maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import i18n from '../../i18n';
import { usePlaceStore } from '../../store/usePlaceStore';
import { usePresenceStore } from '../../store/usePresenceStore';
import { useRoomStore } from '../../store/useRoomStore';
import { clearHoverPlace, setHoverPlace } from '../../stage/presence/channel';
import {
  avatarStack,
  pinChipOffset,
  viewersByPlace,
} from '../../stage/presence/rules';

// Viền coral để chip người không lẫn với ghim POI/cụm số tối màu
const CHIP_CLASS =
  'inline-flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-accent bg-surface px-1 text-[11px] font-bold text-ink shadow-sm';

function nicknameOf(memberId: string): string {
  return (
    useRoomStore.getState().members.find((m) => m.id === memberId)?.nickname ??
    i18n.t('place.defaultMember')
  );
}

function initial(name: string): string {
  return name.trim()[0]?.toUpperCase() ?? '?';
}

function avatarStackElement(ids: string[]): HTMLElement {
  const el = document.createElement('div');
  el.className = 'pointer-events-none flex -space-x-1.5';
  el.dataset.testid = 'map-presence-avatars';
  const names = ids.map(nicknameOf);
  const label = i18n.t('presence.viewing', { count: ids.length, names: names.join(', ') });
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  const { shown, extra } = avatarStack(names);
  for (const name of shown) {
    const chip = document.createElement('span');
    chip.className = CHIP_CLASS;
    chip.textContent = initial(name);
    el.appendChild(chip);
  }
  if (extra > 0) {
    const more = document.createElement('span');
    more.className = CHIP_CLASS;
    more.textContent = i18n.t('presence.more', { count: extra });
    el.appendChild(more);
  }
  return el;
}

export function installPresenceLayer(map: MapLibreMap, placesLayerId: string): void {
  const pinMarkers = new Map<string, { key: string; marker: Marker }>();
  let hoveredPin: string | null = null;

  // --- Gửi: chỉ gửi sự kiện rê lên ghim quán (không phát toạ độ con trỏ chuột) ---
  map.on('mousemove', placesLayerId, (e) => {
    const id = e.features?.[0]?.properties?.id as string | undefined;
    if (!id || id === hoveredPin) return;
    if (hoveredPin) clearHoverPlace(hoveredPin);
    hoveredPin = id;
    setHoverPlace(id);
  });
  map.on('mouseleave', placesLayerId, () => {
    if (hoveredPin) clearHoverPlace(hoveredPin);
    hoveredPin = null;
  });

  // --- Nhận: avatar trên ghim ---
  const renderPins = () => {
    const meId = useRoomStore.getState().currentMember?.id;
    const viewers = viewersByPlace(usePresenceStore.getState().peers, meId);
    const places = usePlaceStore.getState().places;
    const seen = new Set<string>();
    for (const place of places) {
      const ids = viewers[place.id];
      if (!ids?.length || place.latitude == null || place.longitude == null) continue;
      seen.add(place.id);
      const key = `${ids.join(',')}|${ids.map(nicknameOf).join(',')}|${place.longitude},${place.latitude}`;
      const existing = pinMarkers.get(place.id);
      if (existing?.key === key) continue;
      existing?.marker.remove();
      const element = avatarStackElement(ids);
      const label = element.getAttribute('aria-label') ?? '';
      const lngLat: [number, number] = [place.longitude, place.latitude];
      const marker = new maplibregl.Marker({ element, anchor: 'bottom', offset: pinChipOffset(map.project(lngLat).y) })
        .setLngLat(lngLat)
        .addTo(map);
      // Marker ghi đè aria-label thành "Map marker": đặt lại nhãn đọc tên người xem
      element.setAttribute('aria-label', label);
      pinMarkers.set(place.id, { key, marker });
    }
    for (const [id, entry] of pinMarkers) {
      if (!seen.has(id)) {
        entry.marker.remove();
        pinMarkers.delete(id);
      }
    }
  };

  // Ghim trôi lên sát mép trên (dưới ô tìm kiếm) khi kéo bản đồ: lật chip xuống dưới ghim
  map.on('move', () => {
    for (const { marker } of pinMarkers.values()) {
      const next = pinChipOffset(map.project(marker.getLngLat()).y);
      const cur = marker.getOffset();
      if (cur.y !== next[1]) marker.setOffset(next);
    }
  });

  const unsubPresence = usePresenceStore.subscribe((s, prev) => {
    if (s.peers !== prev.peers) renderPins();
  });
  const unsubPlaces = usePlaceStore.subscribe((s, prev) => {
    if (s.places !== prev.places) renderPins();
  });
  const unsubMembers = useRoomStore.subscribe((s, prev) => {
    if (s.members !== prev.members) renderPins();
  });
  renderPins();

  map.once('remove', () => {
    unsubPresence();
    unsubPlaces();
    unsubMembers();
    pinMarkers.forEach((e) => e.marker.remove());
    if (hoveredPin) clearHoverPlace(hoveredPin);
  });
}
