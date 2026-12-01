import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarBlank, ListChecks, MapTrifold } from '../ui';
import { ResizeHandle } from '../discussion/ResizeHandle';
import {
  clampPanelWidth,
  FOCUS_PANEL_DEFAULT_WIDTH,
  FOCUS_PANEL_MIN_WIDTH,
} from '../../store/useDiscussionStore';
import { useWorkspaceLayout } from './workspace';

export type MobileActivityTab = 'activities' | 'map' | 'calendar';
export type DesktopRightTab = 'map' | 'calendar';

const LEFT_COL_FOCUS_WIDTH = 340;
const RIGHT_COL_MIN_WIDTH = 340;
const HANDLES_TOTAL_WIDTH = 20;

export interface ActivityRoomLayoutProps {
  activities: React.ReactNode;
  map: React.ReactNode;
  calendar: React.ReactNode;
  focusPanel?: React.ReactNode;
  focusOpen?: boolean;
  isFocusZoomed?: boolean;
  focusPanelWidth?: number;
  onFocusPanelWidthChange?: (width: number, maxWidth: number) => void;
  activitiesCount: number;
  lockedCount: number;
  scheduleCount: number;
  hasConflicts?: boolean;
  calendarUnlocked: boolean;
  rightTab?: DesktopRightTab;
  onRightTabChange?: (tab: DesktopRightTab) => void;
  mobileTab?: MobileActivityTab;
  onMobileTabChange?: (tab: MobileActivityTab) => void;
}

/**
 * Bo cuc linh hoat 2 cot mac dinh <-> 3 cot khi mo Focus Discussion (Desktop) / 3 tab + overlay (Mobile):
 * - Desktop (>=1024, focus dong): [Chuoi Hoat dong | Ban do / Lich gio]
 * - Desktop (>=1024, focus mo & du cho): [Chuoi Hoat dong | Focus Discussion (320..680px, keo 2 bien) | Ban do / Lich gio]
 * - Viewport hep / Mobile: Focus Panel hien thi dang overlay/drawer, khong ep cot phai nho hon min-width.
 */
export const ActivityRoomLayout: React.FC<ActivityRoomLayoutProps> = ({
  activities,
  map,
  calendar,
  focusPanel,
  focusOpen = false,
  isFocusZoomed = false,
  focusPanelWidth = FOCUS_PANEL_DEFAULT_WIDTH,
  onFocusPanelWidthChange,
  activitiesCount,
  lockedCount,
  scheduleCount,
  hasConflicts = false,
  calendarUnlocked,
  rightTab: controlledRightTab,
  onRightTabChange,
  mobileTab: controlledMobileTab,
  onMobileTabChange,
}) => {
  const { t } = useTranslation();
  const layout = useWorkspaceLayout();
  const isDesktop = layout !== 'mobile';

  const [internalRightTab, setInternalRightTab] = useState<DesktopRightTab>('map');
  const [internalMobileTab, setInternalMobileTab] = useState<MobileActivityTab>('activities');
  const [leftColWidth, setLeftColWidth] = useState<number>(LEFT_COL_FOCUS_WIDTH);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1440,
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') {
      const onResize = () => setContainerWidth(window.innerWidth);
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }
    setContainerWidth(el.clientWidth || window.innerWidth);
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry && entry.contentRect.width > 0) {
        setContainerWidth(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [isDesktop]);

  const activeRightTab: DesktopRightTab = controlledRightTab ?? internalRightTab;
  const activeMobileTab: MobileActivityTab = controlledMobileTab ?? internalMobileTab;

  const setRightTab = (tab: DesktopRightTab) => {
    setInternalRightTab(tab);
    onRightTabChange?.(tab);
  };

  const setMobileTab = (tab: MobileActivityTab) => {
    setInternalMobileTab(tab);
    onMobileTabChange?.(tab);
  };

  const showInlineFocus = Boolean(focusOpen && !isFocusZoomed && focusPanel);
  const availableForFocus =
    containerWidth - LEFT_COL_FOCUS_WIDTH - RIGHT_COL_MIN_WIDTH - HANDLES_TOTAL_WIDTH;
  const canRenderThreeColumns = isDesktop && showInlineFocus && availableForFocus >= FOCUS_PANEL_MIN_WIDTH;

  // Bien phai toi da cua khung chat: giua man hinh (50% containerWidth), luon >= min tong 2 cot trai + chat
  const minCombinedRightEdge = LEFT_COL_FOCUS_WIDTH + HANDLES_TOTAL_WIDTH + FOCUS_PANEL_MIN_WIDTH;
  const maxCombinedRightEdge = Math.min(
    containerWidth - RIGHT_COL_MIN_WIDTH,
    Math.max(minCombinedRightEdge, Math.floor(containerWidth * 0.5)),
  );

  // Cot trai ("Chuoi hoat dong"): min = 340px (muc chua keo), max = cham nguong min cua khung chat
  const maxLeftWidth = Math.max(
    LEFT_COL_FOCUS_WIDTH,
    maxCombinedRightEdge - HANDLES_TOTAL_WIDTH - FOCUS_PANEL_MIN_WIDTH,
  );
  const clampedLeftWidth = Math.max(LEFT_COL_FOCUS_WIDTH, Math.min(maxLeftWidth, leftColWidth));

  // Khung chat: min = FOCUS_PANEL_MIN_WIDTH (muc ban dau), max = bien phai toi da (giua man hinh)
  const effectiveMaxWidth = Math.max(
    FOCUS_PANEL_MIN_WIDTH,
    maxCombinedRightEdge - clampedLeftWidth - HANDLES_TOTAL_WIDTH,
  );
  const clampedFocusWidth = clampPanelWidth(focusPanelWidth, effectiveMaxWidth);

  const handleRightResize = (nextWidth: number) => {
    onFocusPanelWidthChange?.(nextWidth, effectiveMaxWidth);
  };

  const handleLeftResize = (nextLeftWidth: number) => {
    const boundedLeft = Math.max(LEFT_COL_FOCUS_WIDTH, Math.min(maxLeftWidth, Math.round(nextLeftWidth)));
    const currentRightEdge = clampedLeftWidth + HANDLES_TOTAL_WIDTH + clampedFocusWidth;
    const nextMaxFocus = Math.max(
      FOCUS_PANEL_MIN_WIDTH,
      maxCombinedRightEdge - boundedLeft - HANDLES_TOTAL_WIDTH,
    );
    const nextFocusWidth = clampPanelWidth(
      currentRightEdge - HANDLES_TOTAL_WIDTH - boundedLeft,
      nextMaxFocus,
    );
    setLeftColWidth(boundedLeft);
    onFocusPanelWidthChange?.(nextFocusWidth, nextMaxFocus);
  };

  if (isDesktop) {
    return (
      <div
        ref={containerRef}
        className={`ws-root relative flex h-full min-h-0 w-full overflow-hidden ${
          canRenderThreeColumns ? 'room-layout--focus' : ''
        }`}
        data-layout={layout}
        data-focus-mode={canRenderThreeColumns ? '3col' : showInlineFocus ? 'overlay' : '2col'}
        data-testid="activity-room-desktop"
      >
        {/* Left Column: Chuoi Hoat dong */}
        <section
          aria-label={t('workspace.activities.title')}
          style={canRenderThreeColumns ? { width: `${clampedLeftWidth}px` } : undefined}
          className={`relative h-full shrink-0 border-r border-line bg-bg [contain:layout] ${
            canRenderThreeColumns ? '' : 'w-[400px] xl:w-[440px]'
          }`}
        >
          <div className="h-full overflow-y-auto overscroll-contain p-4 pb-20">{activities}</div>
        </section>

        {/* Middle Column: Focus Discussion Panel + 2 Resizable Handles (T2.1) */}
        {canRenderThreeColumns && (
          <>
            <ResizeHandle
              side="left"
              deltaSign={1}
              currentWidth={clampedLeftWidth}
              minWidth={LEFT_COL_FOCUS_WIDTH}
              maxWidth={maxLeftWidth}
              ariaLabel={t('workspace.discussion.resizeLeftAria')}
              onResize={handleLeftResize}
              testId="focus-resize-left"
            />
            <section
              aria-label={t('workspace.discussion.headerSuffix')}
              style={{ width: `${clampedFocusWidth}px` }}
              data-testid="focus-panel-column"
              className="focus-panel relative flex h-full min-h-0 min-w-[320px] shrink-0 flex-col overflow-hidden border-r border-line bg-surface"
            >
              {focusPanel}
            </section>
            <ResizeHandle
              side="right"
              deltaSign={1}
              currentWidth={clampedFocusWidth}
              minWidth={FOCUS_PANEL_MIN_WIDTH}
              maxWidth={effectiveMaxWidth}
              ariaLabel={t('workspace.discussion.resizeRightAria')}
              onResize={handleRightResize}
              testId="focus-resize-right"
            />
          </>
        )}

        {/* Right Column: Ban do + Lich gio (khong thay doi chuc nang / state) */}
        <section
          aria-label={t('room.workspace.mapRegion')}
          className="relative flex min-w-[340px] flex-1 flex-col bg-bg overflow-hidden"
        >
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-4 py-2">
            <div className="inline-flex rounded-field border border-line bg-surface-2 p-0.5" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeRightTab === 'map'}
                onClick={() => setRightTab('map')}
                data-testid="desktop-tab-map"
                className={`inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-caption font-semibold transition-colors ${
                  activeRightTab === 'map' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'
                }`}
              >
                <MapTrifold size={15} aria-hidden="true" />
                <span>{t('workspace.tabs.map')}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeRightTab === 'calendar'}
                onClick={() => setRightTab('calendar')}
                data-testid="desktop-tab-calendar"
                className={`relative inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-caption font-semibold transition-colors ${
                  activeRightTab === 'calendar' ? 'bg-surface text-ink shadow-sm' : 'text-ink-2 hover:text-ink'
                }`}
              >
                <CalendarBlank size={15} aria-hidden="true" />
                <span>{t('workspace.tabs.calendar')}</span>
                {scheduleCount > 0 && (
                  <span className="rounded-full bg-accent-soft px-1.5 py-0.2 text-[11px] text-accent-text tabular-nums">
                    {scheduleCount}
                  </span>
                )}
                {hasConflicts && (
                  <span className="h-2 w-2 rounded-full bg-danger" aria-hidden="true" />
                )}
              </button>
            </div>

            {calendarUnlocked && lockedCount > 0 && (
              <span className="rounded-full bg-success-soft px-2.5 py-0.5 text-caption font-semibold text-success tabular-nums">
                {t('workspace.calendar.unlockedBadge', { count: lockedCount })}
              </span>
            )}
          </div>

          {/* Map stays mounted so WebGL context is preserved */}
          <div className={activeRightTab === 'calendar' ? 'hidden' : 'relative min-h-0 flex-1'}>
            {map}
          </div>

          {activeRightTab === 'calendar' && (
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
              {calendar}
            </div>
          )}
        </section>

        {/* Responsive fallback khi viewport desktop khong du rong cho 3 cot */}
        {showInlineFocus && !canRenderThreeColumns && (
          <div
            data-testid="focus-panel-overlay"
            className="absolute inset-y-0 left-[400px] right-0 z-30 flex flex-col border-l border-line bg-surface shadow-2xl"
          >
            {focusPanel}
          </div>
        )}
      </div>
    );
  }

  // Mobile (<1024px): 3 tabs luôn sẵn sàng (Hoạt động · Bản đồ · Lịch giờ)
  const mobileTabs: {
    id: MobileActivityTab;
    label: string;
    icon: typeof ListChecks;
    badge?: number;
    alert?: boolean;
  }[] = [
    { id: 'activities', label: t('workspace.tabs.activities'), icon: ListChecks, badge: activitiesCount },
    { id: 'map', label: t('workspace.tabs.map'), icon: MapTrifold },
    {
      id: 'calendar',
      label: t('workspace.tabs.calendar'),
      icon: CalendarBlank,
      badge: scheduleCount > 0 ? scheduleCount : lockedCount,
      alert: hasConflicts,
    },
  ];

  return (
    <div className="relative flex h-full min-h-0 w-full flex-col overflow-hidden" data-testid="activity-room-mobile">
      <div className="min-h-0 flex-1 overflow-hidden relative">
        {activeMobileTab === 'activities' && (
          <div className="h-full overflow-y-auto overscroll-contain p-4 pb-6">{activities}</div>
        )}
        <div className={activeMobileTab === 'map' ? 'h-full w-full relative' : 'hidden'}>{map}</div>
        {activeMobileTab === 'calendar' && (
          <div className="h-full overflow-y-auto overscroll-contain p-4 pb-6">{calendar}</div>
        )}

        {/* Mobile Focus Discussion overlay drawer */}
        {showInlineFocus && (
          <div
            data-testid="focus-panel-mobile-overlay"
            className="absolute inset-0 z-30 flex flex-col bg-surface"
          >
            {focusPanel}
          </div>
        )}
      </div>

      {/* Fixed Bottom Navigation */}
      <footer
        className="fixed bottom-0 left-0 right-0 z-tabbar border-t border-line bg-surface"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <nav role="tablist" aria-label={t('room.tab.ariaLabel')} className="flex h-14 items-stretch justify-around px-1">
          {mobileTabs.map((tab) => {
            const selected = activeMobileTab === tab.id;
            const IconComp = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setMobileTab(tab.id)}
                data-testid={`mobile-tab-${tab.id}`}
                className={`relative flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors ${
                  selected ? 'text-accent-text' : 'text-ink-2 hover:text-ink'
                }`}
              >
                {selected && <span className="absolute top-0 h-0.5 w-8 rounded-full bg-accent" />}
                <span className="relative inline-flex items-center">
                  <IconComp size={20} weight={selected ? 'fill' : 'regular'} aria-hidden="true" />
                  {tab.alert && <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-danger" />}
                </span>
                <span className="truncate max-w-full px-1">
                  {tab.label}
                  {tab.badge && tab.badge > 0 ? ` (${tab.badge})` : ''}
                </span>
              </button>
            );
          })}
        </nav>
      </footer>
    </div>
  );
};
