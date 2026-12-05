import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap, MapLayerMouseEvent } from 'maplibre-gl';
import type { Member, SelfMember } from '../../types';
import { characterDataUri, resolveAvatarSeed } from '../ui/characterAvatarUtils';
import { usePinPickStore } from '../../store/usePinPickStore';
import {
  MEMBER_ORIGINS_AREA_FILL,
  collectExactMemberMarkers,
  syncMemberOrigins,
} from './MemberOriginsLayer';

export interface MemberOriginMarkersProps {
  map: MapLibreMap | null;
  mapReady: boolean;
  members: readonly Member[];
  currentMember: SelfMember | null;
  resolvedTheme: 'light' | 'dark';
  onEditOrigin: () => void;
}

interface ActiveAreaPopup {
  memberIds: string[];
  label: string;
  lngLat: [number, number];
}

/**
 * Renders circular avatar markers for self + EXACT friends and click-to-reveal compact name popups.
 * Also handles clicking AREA circles (highlighting the ring + showing a minimal "~name" popup).
 */
export function MemberOriginMarkers({
  map,
  mapReady,
  members,
  currentMember,
  resolvedTheme,
  onEditOrigin,
}: MemberOriginMarkersProps) {
  const { t } = useTranslation();
  const [activeExactId, setActiveExactId] = useState<string | null>(null);
  const [activeArea, setActiveArea] = useState<ActiveAreaPopup | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);

  const exactMarkers = useMemo(
    () => collectExactMemberMarkers(members, currentMember),
    [members, currentMember],
  );

  // Sync AREA circles (and highlight when one is clicked)
  const activeAreaIds = useMemo(() => activeArea?.memberIds ?? [], [activeArea]);
  useEffect(() => {
    if (!map || !mapReady) return;
    try {
      syncMemberOrigins(map, members, currentMember?.id ?? null, activeAreaIds);
    } catch (err) {
      console.warn('[MemberOriginMarkers] syncMemberOrigins error', err);
    }
  }, [map, mapReady, members, currentMember?.id, activeAreaIds, resolvedTheme]);

  // Clear stale selection if member disappeared or switched visibility
  useEffect(() => {
    if (activeExactId && !exactMarkers.some((m) => m.id === activeExactId)) {
      setActiveExactId(null);
    }
  }, [activeExactId, exactMarkers]);

  useEffect(() => {
    if (!activeArea) return;
    const stillVisible = activeArea.memberIds.some((id) =>
      members.some((m) => m.id === id && m.has_origin && m.origin_visibility === 'AREA'),
    );
    if (!stillVisible) setActiveArea(null);
  }, [activeArea, members]);

  // Render circular DiceBear avatar markers for self + EXACT friends
  useEffect(() => {
    if (!map || !mapReady) return;
    const created: maplibregl.Marker[] = [];

    for (const item of exactMarkers) {
      // IMPORTANT: Never set CSS `transform` or `transition: transform` on the root Marker element,
      // because MapLibre GL positions markers every frame via `element.style.transform = translate(...)`.
      const isSelected = activeExactId === item.id;
      const wrapper = document.createElement('div');
      wrapper.style.cssText = `width:30px;height:30px;z-index:${isSelected ? 12 : 8};`;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.dataset.testid = item.isSelf ? 'member-origin-self' : `member-origin-${item.id}`;
      btn.setAttribute(
        'aria-label',
        item.isSelf ? t('map.memberOriginSelf', { name: item.nickname }) : item.nickname,
      );
      const ringColor = item.isSelf ? 'rgb(var(--color-accent))' : '#6366F1';
      btn.style.cssText = [
        'width:100%',
        'height:100%',
        'padding:0',
        'border-radius:9999px',
        `border:2.5px solid ${ringColor}`,
        'background:rgb(var(--color-surface))',
        'overflow:hidden',
        'cursor:pointer',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        `box-shadow:${isSelected ? '0 0 0 3px rgb(var(--color-surface)), 0 4px 12px rgba(0,0,0,0.35)' : '0 2px 6px rgba(0,0,0,0.3)'}`,
        'transition:transform 140ms ease, box-shadow 140ms ease',
        isSelected ? 'transform:scale(1.12)' : 'transform:scale(1)',
      ].join(';');

      const img = document.createElement('img');
      const seed = resolveAvatarSeed(item.avatarUrl, item.id);
      img.src = characterDataUri(seed);
      img.alt = item.nickname;
      img.draggable = false;
      img.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;pointer-events:none;';
      btn.appendChild(img);
      wrapper.appendChild(btn);

      btn.addEventListener('click', (ev) => {
        if (usePinPickStore.getState().active) return;
        ev.stopPropagation();
        setActiveArea(null);
        setActiveExactId((prev) => (prev === item.id ? null : item.id));
      });

      const marker = new maplibregl.Marker({ element: wrapper, anchor: 'center' })
        .setLngLat([item.lng, item.lat])
        .addTo(map);
      created.push(marker);
    }

    return () => {
      for (const m of created) m.remove();
    };
  }, [map, mapReady, exactMarkers, activeExactId, t, resolvedTheme]);

  // Click on AREA circle -> reveal compact "~name" popup; click empty map -> dismiss popup
  useEffect(() => {
    if (!map || !mapReady) return;

    const handleAreaClick = (e: MapLayerMouseEvent) => {
      if (usePinPickStore.getState().active) return;
      const feats = e.features ?? [];
      const seen = new Map<string, string>();
      for (const f of feats) {
        const id = f.properties?.memberId as string | undefined;
        const nickname = f.properties?.nickname as string | undefined;
        if (id && nickname && !seen.has(id)) seen.set(id, nickname);
      }
      if (seen.size === 0) return;
      const memberIds = Array.from(seen.keys());
      const label = Array.from(seen.values())
        .map((n) => `~${n}`)
        .join(', ');
      setActiveExactId(null);
      setActiveArea({
        memberIds,
        label,
        lngLat: [e.lngLat.lng, e.lngLat.lat],
      });
    };

    const handleMapClick = (e: maplibregl.MapMouseEvent) => {
      if (map.getLayer(MEMBER_ORIGINS_AREA_FILL)) {
        const hits = map.queryRenderedFeatures(e.point, { layers: [MEMBER_ORIGINS_AREA_FILL] });
        if (hits.length > 0) return;
      }
      setActiveExactId(null);
      setActiveArea(null);
    };

    const handleEnter = () => {
      if (!usePinPickStore.getState().active) map.getCanvas().style.cursor = 'pointer';
    };
    const handleLeave = () => {
      map.getCanvas().style.cursor = '';
    };

    map.on('click', MEMBER_ORIGINS_AREA_FILL, handleAreaClick);
    map.on('mouseenter', MEMBER_ORIGINS_AREA_FILL, handleEnter);
    map.on('mouseleave', MEMBER_ORIGINS_AREA_FILL, handleLeave);
    map.on('click', handleMapClick);

    return () => {
      map.off('click', MEMBER_ORIGINS_AREA_FILL, handleAreaClick);
      map.off('mouseenter', MEMBER_ORIGINS_AREA_FILL, handleEnter);
      map.off('mouseleave', MEMBER_ORIGINS_AREA_FILL, handleLeave);
      map.off('click', handleMapClick);
    };
  }, [map, mapReady]);

  // Dismiss popup on Esc
  useEffect(() => {
    if (!activeExactId && !activeArea) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveExactId(null);
        setActiveArea(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeExactId, activeArea]);

  // Mount single compact MapLibre Popup right above clicked avatar or AREA ring
  useEffect(() => {
    popupRef.current?.remove();
    popupRef.current = null;
    if (!map || !mapReady) return;

    let lngLat: [number, number] | null = null;
    let text = '';
    let offset = 20;
    let isSelf = false;

    if (activeExactId) {
      const target = exactMarkers.find((m) => m.id === activeExactId);
      if (target) {
        lngLat = [target.lng, target.lat];
        isSelf = target.isSelf;
        text = target.isSelf
          ? t('map.memberOriginSelf', { name: target.nickname })
          : target.nickname;
        offset = 20;
      }
    } else if (activeArea) {
      lngLat = activeArea.lngLat;
      text = activeArea.label;
      offset = 8;
    }

    if (!lngLat || !text) return;

    const pill = document.createElement('div');
    pill.dataset.testid = 'member-origin-popup';
    pill.textContent = text;
    pill.style.cssText = [
      'padding:4px 10px',
      'border-radius:9999px',
      'font-size:12px',
      'font-weight:600',
      'line-height:1.3',
      'white-space:nowrap',
      'color:rgb(var(--color-ink))',
      'background:rgb(var(--color-surface))',
      'border:1px solid rgb(var(--color-line))',
      'box-shadow:var(--shadow-float)',
    ].join(';');

    if (isSelf) {
      pill.className = 'flex items-center gap-2';
      const editButton = document.createElement('button');
      editButton.type = 'button';
      editButton.textContent = t('algo.origin.editLocation');
      editButton.className = 'min-h-11 rounded-full px-2 text-accent-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text';
      editButton.addEventListener('click', (event) => {
        event.stopPropagation();
        setActiveExactId(null);
        onEditOrigin();
      });
      pill.appendChild(editButton);
    }

    const popup = new maplibregl.Popup({
      closeButton: false,
      closeOnClick: false,
      offset,
      className: 'member-origin-pill-popup',
    })
      .setLngLat(lngLat)
      .setDOMContent(pill)
      .addTo(map);

    popupRef.current = popup;
    return () => {
      popup.remove();
      popupRef.current = null;
    };
  }, [map, mapReady, activeExactId, activeArea, exactMarkers, t, resolvedTheme, onEditOrigin]);

  return null;
}
