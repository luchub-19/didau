import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CalendarBlank, ListChecks, MapTrifold, Tray } from '../ui';
import { useWorkspaceLayout } from './workspace';

export type MobileActivityTab = 'pool' | 'activities' | 'map' | 'calendar';
export type DesktopRightTab = 'map' | 'calendar';

export interface ActivityRoomLayoutProps {
  pool: React.ReactNode;
  activities: React.ReactNode;
  map: React.ReactNode;
  calendar: React.ReactNode;
  poolCount: number;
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
 * Bố cục ổn định không khóa cứng theo pha:
 * - Desktop (>=1024): 3 cột song song [Kho quán | Chuỗi Hoạt động | Bản đồ / Lịch giờ]
 * - Mobile (<1024): 4 tab [Kho quán · Hoạt động · Bản đồ · Lịch giờ]
 */
export const ActivityRoomLayout: React.FC<ActivityRoomLayoutProps> = ({
  pool,
  activities,
  map,
  calendar,
  poolCount,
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

  if (isDesktop) {
    return (
      <div
        className="ws-root flex h-full min-h-0 w-full overflow-hidden"
        data-layout={layout}
        data-testid="activity-room-desktop"
      >
        {/* Column 1: Kho quán */}
        <section
          aria-label={t('workspace.pool.title')}
          className="relative h-full w-[300px] xl:w-[330px] shrink-0 border-r border-line bg-bg [contain:layout]"
        >
          <div className="h-full overflow-y-auto overscroll-contain p-4 pb-20">{pool}</div>
        </section>

        {/* Column 2: Chuỗi Hoạt động */}
        <section
          aria-label={t('workspace.activities.title')}
          className="relative h-full w-[360px] xl:w-[410px] shrink-0 border-r border-line bg-bg [contain:layout]"
        >
          <div className="h-full overflow-y-auto overscroll-contain p-4 pb-20">{activities}</div>
        </section>

        {/* Column 3: Bản đồ + Lịch giờ luôn sẵn sàng chuyển đổi */}
        <section
          aria-label={t('room.workspace.mapRegion')}
          className="relative flex min-w-0 flex-1 flex-col bg-bg overflow-hidden"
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
      </div>
    );
  }

  // Mobile (<1024px): 4 tabs luôn sẵn sàng (Kho quán · Hoạt động · Bản đồ · Lịch giờ)
  const mobileTabs: {
    id: MobileActivityTab;
    label: string;
    icon: typeof Tray;
    badge?: number;
    alert?: boolean;
  }[] = [
    { id: 'pool', label: t('workspace.tabs.pool'), icon: Tray, badge: poolCount },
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
        {activeMobileTab === 'pool' && (
          <div className="h-full overflow-y-auto overscroll-contain p-4 pb-6">{pool}</div>
        )}
        {activeMobileTab === 'activities' && (
          <div className="h-full overflow-y-auto overscroll-contain p-4 pb-6">{activities}</div>
        )}
        <div className={activeMobileTab === 'map' ? 'h-full w-full relative' : 'hidden'}>{map}</div>
        {activeMobileTab === 'calendar' && (
          <div className="h-full overflow-y-auto overscroll-contain p-4 pb-6">{calendar}</div>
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
