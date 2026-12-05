import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Wordmark } from '../components/shell/Wordmark';
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher';
import {
  ArrowLeft,
  ArrowsClockwise,
  Broom,
  Button,
  ChartBar,
  ConfirmSheet,
  Eye,
  MagnifyingGlass,
  PencilSimple,
  Sheet,
  ShieldCheck,
  SignOut,
  Star,
  TextField,
  ThemeSwitcher,
  Trash,
  Users,
  toast,
} from '../components/ui';
import {
  adminApi,
  type AdminCleanupResponse,
  type AdminFeedbackItem,
  type AdminFeedbackSummaryResponse,
  type AdminOverviewResponse,
  type AdminRoomDetailResponse,
  type AdminRoomItem,
} from '../services/api/adminApi';
import { AdminFeedbackTab } from '../components/feedback/AdminFeedbackTab';
import { useLanguage } from '../i18n/useLanguage';
import { authStorage, type AuthUser } from '../services/storage/authStorage';

export interface AdminPageProps {
  onGoHome: () => void;
}

type AdminTab = 'overview' | 'rooms' | 'users' | 'feedback';
type ChartMetric = 'page_views' | 'api_requests' | 'rooms_created';

function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatDayLabel(dayStr: string): string {
  const parts = dayStr.split('-');
  if (parts.length === 3) return `${parts[2]}/${parts[1]}`;
  return dayStr;
}

export const AdminPage: React.FC<AdminPageProps> = ({ onGoHome }) => {
  const { t } = useTranslation();
  const { lang } = useLanguage();

  const [token, setToken] = useState<string | null>(() => authStorage.getAdminToken());
  const [adminUser, setAdminUser] = useState<string>(
    () => authStorage.getAdminUsername() ?? 'admin',
  );

  // Login form state
  const [loginUsername, setLoginUsername] = useState('admin');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Dashboard state
  const [tab, setTab] = useState<AdminTab>('overview');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('page_views');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Rooms state
  const [rooms, setRooms] = useState<AdminRoomItem[]>([]);
  const [roomsTotal, setRoomsTotal] = useState(0);
  const [roomQuery, setRoomQuery] = useState('');
  const [roomCity, setRoomCity] = useState('');
  const [roomStatus, setRoomStatus] = useState('');
  const [roomDetail, setRoomDetail] = useState<AdminRoomDetailResponse | null>(null);
  const [roomDetailOpen, setRoomDetailOpen] = useState(false);
  const [roomToDelete, setRoomToDelete] = useState<AdminRoomItem | null>(null);
  const [deletingRoom, setDeletingRoom] = useState(false);

  // Cleanup sheet state
  const [cleanupOpen, setCleanupOpen] = useState(false);
  const [cleanupDays, setCleanupDays] = useState('30');
  const [cleanupEmptyOnly, setCleanupEmptyOnly] = useState(true);
  const [cleanupPreview, setCleanupPreview] = useState<AdminCleanupResponse | null>(null);
  const [cleanupBusy, setCleanupBusy] = useState(false);

  // Users state
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [usersTotal, setUsersTotal] = useState(0);
  const [userQuery, setUserQuery] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [editUsername, setEditUsername] = useState('');
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editRole, setEditRole] = useState<'USER' | 'ADMIN'>('USER');
  const [editActive, setEditActive] = useState(true);
  const [editPassword, setEditPassword] = useState('');
  const [savingUser, setSavingUser] = useState(false);
  const [userEditError, setUserEditError] = useState<string | null>(null);
  const [userToDelete, setUserToDelete] = useState<AuthUser | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  // Product feedback summary state
  const [feedbackSummary, setFeedbackSummary] = useState<AdminFeedbackSummaryResponse | null>(null);
  const [feedbackLoading, setFeedbackLoading] = useState(false);

  const handleAuthFailure = useCallback((err: unknown): boolean => {
    const code = (err as { code?: string; status?: number } | null)?.code;
    const status = (err as { status?: number } | null)?.status;
    if (status === 401 || code === 'ADMIN_UNAUTHORIZED') {
      authStorage.clearAdminSession();
      setToken(null);
      return true;
    }
    return false;
  }, []);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await adminApi.getOverview();
      setOverview(data);
    } catch (err) {
      if (!handleAuthFailure(err)) {
        setLoadError(t('admin.errLoad'));
      }
    } finally {
      setLoading(false);
    }
  }, [handleAuthFailure, t]);

  const fetchRooms = useCallback(async () => {
    try {
      const res = await adminApi.listRooms({
        q: roomQuery.trim() || undefined,
        city: roomCity || undefined,
        status: roomStatus || undefined,
        limit: 100,
      });
      setRooms(res.items);
      setRoomsTotal(res.total);
    } catch (err) {
      handleAuthFailure(err);
    }
  }, [roomQuery, roomCity, roomStatus, handleAuthFailure]);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await adminApi.listUsers({
        q: userQuery.trim() || undefined,
        is_active:
          userStatusFilter === 'all' ? undefined : userStatusFilter === 'active',
        limit: 100,
      });
      setUsers(res.items);
      setUsersTotal(res.total);
    } catch (err) {
      handleAuthFailure(err);
    }
  }, [userQuery, userStatusFilter, handleAuthFailure]);

  const fetchFeedback = useCallback(async () => {
    setFeedbackLoading(true);
    try {
      const res = await adminApi.listFeedback(200);
      setFeedbackSummary(res);
    } catch (err) {
      handleAuthFailure(err);
    } finally {
      setFeedbackLoading(false);
    }
  }, [handleAuthFailure]);

  const handleDeleteFeedback = useCallback(
    async (item: AdminFeedbackItem) => {
      try {
        await adminApi.deleteFeedback(item.id);
        toast.success(lang === 'vi' ? 'Đã xoá phản hồi' : 'Feedback deleted');
        await fetchFeedback();
      } catch (err) {
        if (!handleAuthFailure(err)) {
          toast.error(lang === 'vi' ? 'Không thể xoá phản hồi' : 'Failed to delete feedback');
        }
      }
    },
    [fetchFeedback, handleAuthFailure, lang],
  );

  useEffect(() => {
    if (!token) return;
    fetchOverview();
    fetchFeedback();
  }, [token, fetchOverview, fetchFeedback]);

  useEffect(() => {
    if (!token || tab !== 'rooms') return;
    fetchRooms();
  }, [token, tab, fetchRooms]);

  useEffect(() => {
    if (!token || tab !== 'users') return;
    fetchUsers();
  }, [token, tab, fetchUsers]);

  useEffect(() => {
    if (!token || tab !== 'feedback') return;
    fetchFeedback();
  }, [token, tab, fetchFeedback]);

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loginLoading) return;
    setLoginError(null);
    setLoginLoading(true);
    try {
      const res = await adminApi.login(loginUsername.trim(), loginPassword);
      authStorage.setAdminSession(res.token, res.username);
      setToken(res.token);
      setAdminUser(res.username);
      setLoginPassword('');
    } catch {
      setLoginError(t('admin.errLogin'));
    } finally {
      setLoginLoading(false);
    }
  };

  const handleAdminLogout = () => {
    authStorage.clearAdminSession();
    setToken(null);
    setOverview(null);
  };

  const handleRefreshAll = () => {
    fetchOverview();
    if (tab === 'rooms') fetchRooms();
    if (tab === 'users') fetchUsers();
    if (tab === 'feedback') fetchFeedback();
  };

  const handleInspectRoom = async (roomId: string) => {
    try {
      const detail = await adminApi.getRoomDetail(roomId);
      setRoomDetail(detail);
      setRoomDetailOpen(true);
    } catch (err) {
      if (!handleAuthFailure(err)) {
        toast.error(t('admin.errLoad'));
      }
    }
  };

  const handleConfirmDeleteRoom = async () => {
    if (!roomToDelete) return;
    setDeletingRoom(true);
    try {
      await adminApi.deleteRoom(roomToDelete.id);
      toast.success(t('admin.rooms.deleteSuccess', { code: roomToDelete.code }));
      setRoomToDelete(null);
      if (roomDetail?.id === roomToDelete.id) {
        setRoomDetailOpen(false);
        setRoomDetail(null);
      }
      fetchRooms();
      fetchOverview();
    } catch (err) {
      if (!handleAuthFailure(err)) {
        toast.error(t('admin.rooms.deleteError'));
      }
    } finally {
      setDeletingRoom(false);
    }
  };

  const handleRunCleanup = async (dryRun: boolean) => {
    setCleanupBusy(true);
    try {
      const days = Math.max(0, Number.parseInt(cleanupDays, 10) || 0);
      const res = await adminApi.cleanupRooms({
        older_than_days: days,
        empty_only: cleanupEmptyOnly,
        dry_run: dryRun,
      });
      setCleanupPreview(res);
      if (!dryRun) {
        toast.success(t('admin.rooms.cleanupSuccess', { count: res.deleted_count }));
        fetchRooms();
        fetchOverview();
      }
    } catch (err) {
      if (!handleAuthFailure(err)) {
        toast.error(t('admin.rooms.deleteError'));
      }
    } finally {
      setCleanupBusy(false);
    }
  };

  const openEditUser = (u: AuthUser) => {
    setEditingUser(u);
    setEditUsername(u.username);
    setEditDisplayName(u.display_name ?? '');
    setEditRole(u.role === 'ADMIN' ? 'ADMIN' : 'USER');
    setEditActive(u.is_active);
    setEditPassword('');
    setUserEditError(null);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser || savingUser) return;
    setUserEditError(null);
    const cleanUsername = editUsername.trim();
    if (cleanUsername.length < 2) {
      setUserEditError(t('auth.errUsernameShort'));
      return;
    }
    if (editPassword && editPassword.length < 4) {
      setUserEditError(t('auth.errPasswordShort'));
      return;
    }

    setSavingUser(true);
    try {
      const updated = await adminApi.updateUser(editingUser.id, {
        username: cleanUsername,
        display_name: editDisplayName.trim(),
        role: editRole,
        is_active: editActive,
        ...(editPassword ? { password: editPassword } : {}),
      });
      toast.success(t('admin.users.updateSuccess', { name: updated.username }));
      setEditingUser(null);
      fetchUsers();
      fetchOverview();
    } catch (err: unknown) {
      if (!handleAuthFailure(err)) {
        const code = (err as { code?: string } | null)?.code;
        setUserEditError(
          code === 'USERNAME_TAKEN' ? t('auth.errUsernameTaken') : t('admin.users.updateError'),
        );
      }
    } finally {
      setSavingUser(false);
    }
  };

  const handleConfirmDeleteUser = async () => {
    if (!userToDelete) return;
    setDeletingUser(true);
    try {
      await adminApi.deleteUser(userToDelete.id);
      toast.success(t('admin.users.deleteSuccess', { name: userToDelete.username }));
      setUserToDelete(null);
      fetchUsers();
      fetchOverview();
    } catch (err) {
      if (!handleAuthFailure(err)) {
        toast.error(t('admin.users.deleteError'));
      }
    } finally {
      setDeletingUser(false);
    }
  };

  // ── Admin Login Gate ──────────────────────────────────────────────────────
  if (!token) {
    return (
      <div className="min-h-dvh bg-bg text-ink flex flex-col">
        <header className="border-b border-line bg-surface px-4 sm:px-6 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-2 text-label font-medium text-ink-2 hover:text-ink"
          >
            <ArrowLeft size={18} aria-hidden="true" />
            <span>{t('admin.backHome')}</span>
          </button>
          <div className="flex items-center gap-2">
            <ThemeSwitcher tone="app" />
            <LanguageSwitcher />
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-card border border-line bg-surface p-6 sm:p-8 shadow-float">
            <div className="mb-6 flex items-center justify-between">
              <Wordmark size={26} />
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-3 py-1 text-caption font-semibold text-accent-text">
                <ShieldCheck size={14} aria-hidden="true" />
                {t('admin.badge')}
              </span>
            </div>

            <h1 className="text-xl font-bold text-ink">{t('admin.loginTitle')}</h1>
            <p className="mt-1 text-sm text-ink-2">{t('admin.loginDesc')}</p>

            <form onSubmit={handleAdminLogin} className="mt-6 space-y-4">
              <TextField
                label={t('admin.usernameLabel')}
                value={loginUsername}
                onChange={(e) => setLoginUsername(e.target.value)}
                autoComplete="username"
                required
              />
              <TextField
                label={t('admin.passwordLabel')}
                type="password"
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                autoComplete="current-password"
                required
              />

              {loginError && (
                <p role="alert" className="text-caption font-medium text-danger">
                  {loginError}
                </p>
              )}

              <Button type="submit" loading={loginLoading} className="w-full">
                {t('admin.loginSubmit')}
              </Button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  // ── Admin Dashboard ───────────────────────────────────────────────────────
  const chartData = overview?.daily_traffic ?? [];
  const maxChartVal = Math.max(1, ...chartData.map((d) => d[chartMetric]));

  return (
    <div className="min-h-dvh bg-bg text-ink flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur px-4 sm:px-6 py-2.5">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onGoHome}
              className="inline-flex items-center gap-2 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
              aria-label={t('admin.backHome')}
            >
              <Wordmark size={24} />
            </button>
            <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-caption font-semibold text-accent-text">
              <ShieldCheck size={14} aria-hidden="true" />
              {t('admin.badge')} · {adminUser}
            </span>
            {overview && (
              <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-success-soft px-2.5 py-0.5 text-caption font-semibold text-success">
                <span className="h-2 w-2 rounded-full bg-success" />
                {t('admin.onlineBadge', { count: overview.realtime.active_ws_connections })}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <ThemeSwitcher tone="app" />
            <Button size="md" variant="secondary" onClick={handleRefreshAll} loading={loading}>
              <ArrowsClockwise size={15} aria-hidden="true" />
              <span className="hidden sm:inline">{t('admin.refresh')}</span>
            </Button>
            <LanguageSwitcher />
            <Button size="md" variant="ghost" onClick={onGoHome}>
              <ArrowLeft size={15} aria-hidden="true" />
              <span className="hidden sm:inline">{t('admin.backHome')}</span>
            </Button>
            <Button size="md" variant="ghost" onClick={handleAdminLogout}>
              <SignOut size={15} aria-hidden="true" />
              <span className="hidden sm:inline">{t('admin.logout')}</span>
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 space-y-6">
        {/* Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-line pb-3">
          <button
            type="button"
            onClick={() => setTab('overview')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-field px-4 text-label font-semibold transition-colors ${
              tab === 'overview'
                ? 'bg-accent text-ink'
                : 'bg-surface text-ink-2 border border-line hover:text-ink'
            }`}
          >
            <ChartBar size={16} aria-hidden="true" />
            {t('admin.tabs.overview')}
          </button>
          <button
            type="button"
            onClick={() => setTab('rooms')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-field px-4 text-label font-semibold transition-colors ${
              tab === 'rooms'
                ? 'bg-accent text-ink'
                : 'bg-surface text-ink-2 border border-line hover:text-ink'
            }`}
          >
            <Eye size={16} aria-hidden="true" />
            {t('admin.tabs.rooms')}
            {overview && (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-2">
                {overview.totals.rooms}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-field px-4 text-label font-semibold transition-colors ${
              tab === 'users'
                ? 'bg-accent text-ink'
                : 'bg-surface text-ink-2 border border-line hover:text-ink'
            }`}
          >
            <Users size={16} aria-hidden="true" />
            {t('admin.tabs.users')}
            {overview && (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-2">
                {overview.totals.users}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('feedback')}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-field px-4 text-label font-semibold transition-colors ${
              tab === 'feedback'
                ? 'bg-accent text-ink'
                : 'bg-surface text-ink-2 border border-line hover:text-ink'
            }`}
          >
            <Star size={16} weight="fill" aria-hidden="true" />
            {lang === 'vi' ? 'Đánh giá' : 'Feedback'}
            {feedbackSummary && (
              <span className="rounded-full bg-surface-2 px-2 py-0.5 text-xs text-ink-2">
                {feedbackSummary.total}
              </span>
            )}
          </button>
        </div>

        {loadError && (
          <div className="rounded-card border border-danger/30 bg-danger-soft p-4 text-sm text-danger">
            {loadError}
          </div>
        )}

        {/* ── TAB 1: OVERVIEW & TRAFFIC ──────────────────────────────────── */}
        {tab === 'overview' && (
          <div className="space-y-6">
            {!overview ? (
              <p className="text-sm text-ink-2">{t('admin.loading')}</p>
            ) : (
              <>
                {/* KPI Cards */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="rounded-card border border-line bg-surface p-4">
                    <p className="text-caption font-medium text-ink-3">{t('admin.kpi.pageViews')}</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                      {overview.totals.total_page_views.toLocaleString()}
                    </p>
                    <p className="mt-1 text-caption text-ink-2">
                      {t('admin.kpi.apiRequests')}:{' '}
                      <strong className="tabular-nums">
                        {overview.totals.total_api_requests.toLocaleString()}
                      </strong>
                    </p>
                  </div>

                  <div className="rounded-card border border-line bg-surface p-4">
                    <p className="text-caption font-medium text-ink-3">{t('admin.kpi.onlineNow')}</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-success">
                      {overview.realtime.active_ws_connections.toLocaleString()}
                    </p>
                    <p className="mt-1 text-caption text-ink-2">
                      {t('admin.kpi.onlineSub', { rooms: overview.realtime.active_ws_rooms })}
                    </p>
                  </div>

                  <div className="rounded-card border border-line bg-surface p-4">
                    <p className="text-caption font-medium text-ink-3">{t('admin.kpi.rooms')}</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                      {overview.totals.rooms.toLocaleString()}
                    </p>
                    <p className="mt-1 text-caption text-ink-2">
                      {t('admin.kpi.roomsActive', { count: overview.totals.active_rooms })}
                    </p>
                  </div>

                  <div className="rounded-card border border-line bg-surface p-4">
                    <p className="text-caption font-medium text-ink-3">{t('admin.kpi.users')}</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                      {overview.totals.users.toLocaleString()}
                    </p>
                    <p className="mt-1 text-caption text-ink-2">
                      {t('admin.kpi.usersActive', {
                        count: overview.totals.active_users,
                        members: overview.totals.members,
                      })}
                    </p>
                  </div>

                  <div className="rounded-card border border-line bg-surface p-4">
                    <p className="text-caption font-medium text-ink-3">{t('admin.kpi.content')}</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                      {overview.totals.places.toLocaleString()}
                    </p>
                    <p className="mt-1 text-caption text-ink-2">
                      {t('admin.kpi.contentSub', {
                        places: overview.totals.places,
                        votes: overview.totals.votes,
                        messages: overview.totals.messages,
                      })}
                    </p>
                  </div>

                  <div className="rounded-card border border-line bg-surface p-4">
                    <p className="text-caption font-medium text-ink-3">{t('admin.kpi.pois')}</p>
                    <p className="mt-1 text-2xl font-bold tabular-nums text-ink">
                      {overview.totals.pois.toLocaleString()}
                    </p>
                    <p className="mt-1 text-caption text-ink-2">{t('admin.kpi.poisSub')}</p>
                  </div>
                </div>

                {/* 14-day Traffic Chart */}
                <section className="rounded-card border border-line bg-surface p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                      <h2 className="text-base font-bold text-ink">{t('admin.chart.title')}</h2>
                      <p className="text-caption text-ink-3">{t('admin.chart.subtitle')}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {(
                        [
                          ['page_views', t('admin.chart.pageViews')],
                          ['api_requests', t('admin.chart.apiRequests')],
                          ['rooms_created', t('admin.chart.roomsCreated')],
                        ] as const
                      ).map(([metric, label]) => (
                        <button
                          key={metric}
                          type="button"
                          onClick={() => setChartMetric(metric)}
                          className={`rounded-full px-3 py-1 text-caption font-semibold transition-colors ${
                            chartMetric === metric
                              ? 'bg-accent text-ink'
                              : 'bg-surface-2 text-ink-2 hover:text-ink'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-7 sm:grid-cols-[repeat(14,minmax(0,1fr))] gap-2 items-end h-44 pt-4">
                    {chartData.map((point) => {
                      const val = point[chartMetric];
                      const pct = Math.max(4, Math.round((val / maxChartVal) * 100));
                      return (
                        <div
                          key={point.day}
                          className="flex flex-col items-center gap-1.5 h-full justify-end"
                          title={`${point.day}: ${val}`}
                        >
                          <span className="text-xs font-semibold tabular-nums text-ink-2">
                            {val}
                          </span>
                          <div className="w-full max-w-[28px] flex-1 flex items-end">
                            <div
                              className="w-full rounded-t-md bg-accent/85 transition-colors"
                              style={{ height: `${pct}%` }}
                            />
                          </div>
                          <span className="text-xs text-ink-3 tabular-nums">
                            {formatDayLabel(point.day)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Breakdowns + Realtime + System */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                  <div className="rounded-card border border-line bg-surface p-4 space-y-3">
                    <h3 className="text-sm font-bold text-ink">{t('admin.breakdown.cityTitle')}</h3>
                    <div className="space-y-2">
                      {Object.entries(overview.rooms_by_city).length === 0 ? (
                        <p className="text-caption text-ink-3">{t('admin.recent.empty')}</p>
                      ) : (
                        Object.entries(overview.rooms_by_city).map(([city, count]) => (
                          <div key={city} className="flex items-center justify-between text-sm">
                            <span className="font-medium text-ink">{city}</span>
                            <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-caption font-semibold tabular-nums">
                              {count}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                    <hr className="border-line" />
                    <h3 className="text-sm font-bold text-ink">{t('admin.breakdown.statusTitle')}</h3>
                    <div className="space-y-1.5">
                      {Object.entries(overview.rooms_by_status).map(([st, count]) => (
                        <div key={st} className="flex items-center justify-between text-caption">
                          <span className="text-ink-2">{st}</span>
                          <span className="font-semibold tabular-nums text-ink">{count}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="rounded-card border border-line bg-surface p-4 space-y-3">
                    <h3 className="text-sm font-bold text-ink">{t('admin.breakdown.onlineTitle')}</h3>
                    {overview.realtime.online_rooms.length === 0 ? (
                      <p className="text-caption text-ink-3">{t('admin.breakdown.noOnline')}</p>
                    ) : (
                      <ul className="space-y-2">
                        {overview.realtime.online_rooms.map((r) => (
                          <li
                            key={r.room_id}
                            className="flex items-center justify-between gap-2 rounded-field bg-surface-2 px-3 py-2 text-caption"
                          >
                            <div className="min-w-0">
                              <span className="font-mono font-bold text-ink">
                                {r.code ?? r.room_id.slice(0, 6)}
                              </span>
                              {r.title && (
                                <p className="truncate text-ink-2">{r.title}</p>
                              )}
                            </div>
                            <span className="shrink-0 rounded-full bg-success-soft px-2 py-0.5 font-semibold text-success tabular-nums">
                              {r.connections}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="rounded-card border border-line bg-surface p-4 space-y-2.5">
                    <h3 className="text-sm font-bold text-ink">{t('admin.breakdown.systemTitle')}</h3>
                    <div className="flex justify-between text-caption">
                      <span className="text-ink-3">{t('admin.breakdown.env')}</span>
                      <span className="font-mono font-semibold text-ink">{overview.system.app_env}</span>
                    </div>
                    <div className="flex justify-between text-caption">
                      <span className="text-ink-3">{t('admin.breakdown.placesProvider')}</span>
                      <span className="font-mono font-semibold text-ink">
                        {overview.system.places_provider}
                      </span>
                    </div>
                    <div className="flex justify-between text-caption">
                      <span className="text-ink-3">{t('admin.breakdown.routingProvider')}</span>
                      <span className="font-mono font-semibold text-ink">
                        {overview.system.routing_provider}
                      </span>
                    </div>
                    <div className="flex justify-between text-caption">
                      <span className="text-ink-3">{t('admin.breakdown.database')}</span>
                      <span className="font-mono font-semibold text-success">
                        {overview.system.db_status}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Recent Rooms & Recent Users */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-card border border-line bg-surface p-4">
                    <h3 className="mb-3 text-sm font-bold text-ink">{t('admin.recent.roomsTitle')}</h3>
                    {overview.recent_rooms.length === 0 ? (
                      <p className="text-caption text-ink-3">{t('admin.recent.empty')}</p>
                    ) : (
                      <div className="space-y-2">
                        {overview.recent_rooms.map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between gap-2 rounded-field border border-line px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-caption font-bold text-accent-text">
                                  {r.code}
                                </span>
                                <span className="truncate text-sm font-medium text-ink">
                                  {r.title}
                                </span>
                              </div>
                              <p className="text-caption text-ink-3">
                                {r.city} · {r.member_count}/{r.place_count}/{r.vote_count} ·{' '}
                                {formatShortDate(r.created_at)}
                              </p>
                            </div>
                            <Button
                              size="md"
                              variant="ghost"
                              onClick={() => handleInspectRoom(r.id)}
                            >
                              {t('admin.rooms.viewBtn')}
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-card border border-line bg-surface p-4">
                    <h3 className="mb-3 text-sm font-bold text-ink">{t('admin.recent.usersTitle')}</h3>
                    {overview.recent_users.length === 0 ? (
                      <p className="text-caption text-ink-3">{t('admin.recent.empty')}</p>
                    ) : (
                      <div className="space-y-2">
                        {overview.recent_users.map((u) => (
                          <div
                            key={u.id}
                            className="flex items-center justify-between gap-2 rounded-field border border-line px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-ink">
                                {u.username}
                                {u.display_name ? ` (${u.display_name})` : ''}
                              </p>
                              <p className="text-caption text-ink-3">
                                {u.role} · {formatShortDate(u.created_at)}
                              </p>
                            </div>
                            <Button size="md" variant="ghost" onClick={() => openEditUser(u)}>
                              {t('admin.users.editBtn')}
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* ── TAB 2: ROOMS MANAGEMENT ────────────────────────────────────── */}
        {tab === 'rooms' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4">
              <div className="relative flex-1 min-w-[200px]">
                <MagnifyingGlass
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={roomQuery}
                  onChange={(e) => setRoomQuery(e.target.value)}
                  placeholder={t('admin.rooms.searchPlaceholder')}
                  className="h-10 w-full rounded-field border border-line bg-bg pl-9 pr-3 text-sm text-ink focus:border-accent-text focus:outline-none"
                />
              </div>

              <select
                value={roomCity}
                onChange={(e) => setRoomCity(e.target.value)}
                className="h-10 rounded-field border border-line bg-bg px-3 text-sm text-ink"
              >
                <option value="">{t('admin.rooms.allCities')}</option>
                <option value="HCM">HCM</option>
                <option value="HN">HN</option>
              </select>

              <select
                value={roomStatus}
                onChange={(e) => setRoomStatus(e.target.value)}
                className="h-10 rounded-field border border-line bg-bg px-3 text-sm text-ink"
              >
                <option value="">{t('admin.rooms.allStatuses')}</option>
                <option value="PLANNING">PLANNING</option>
                <option value="VOTING">VOTING</option>
                <option value="FINALIZED">FINALIZED</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="ARCHIVED">ARCHIVED</option>
              </select>

              <span className="text-caption font-semibold text-ink-2">
                {t('admin.rooms.totalLabel', { count: roomsTotal })}
              </span>

              <Button
                size="md"
                variant="secondary"
                onClick={() => {
                  setCleanupPreview(null);
                  setCleanupOpen(true);
                }}
              >
                <Broom size={15} aria-hidden="true" />
                {t('admin.rooms.cleanupBtn')}
              </Button>
            </div>

            <div className="overflow-x-auto rounded-card border border-line bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-surface-2 text-caption font-semibold text-ink-2">
                  <tr>
                    <th className="px-4 py-3">{t('admin.rooms.colCode')}</th>
                    <th className="px-4 py-3">{t('admin.rooms.colTitle')}</th>
                    <th className="px-4 py-3">{t('admin.rooms.colCity')}</th>
                    <th className="px-4 py-3">{t('admin.rooms.colStatus')}</th>
                    <th className="px-4 py-3">{t('admin.rooms.colStats')}</th>
                    <th className="px-4 py-3">{t('admin.rooms.colCreated')}</th>
                    <th className="px-4 py-3 text-right">{t('admin.rooms.colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {rooms.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-ink-3">
                        {t('admin.rooms.empty')}
                      </td>
                    </tr>
                  ) : (
                    rooms.map((r) => (
                      <tr key={r.id} className="hover:bg-surface-2/60">
                        <td className="px-4 py-3 font-mono font-bold text-accent-text">
                          {r.code}
                          {r.online_connections > 0 && (
                            <span className="ml-1.5 inline-block h-2 w-2 rounded-full bg-success" />
                          )}
                        </td>
                        <td className="px-4 py-3 max-w-[260px] truncate font-medium text-ink">
                          {r.title}
                        </td>
                        <td className="px-4 py-3 text-ink-2">{r.city}</td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-caption font-semibold text-ink-2">
                            {r.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums text-ink-2">
                          {r.member_count} / {r.place_count} / {r.vote_count}
                        </td>
                        <td className="px-4 py-3 text-caption text-ink-3 whitespace-nowrap">
                          {formatShortDate(r.created_at)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              size="md"
                              variant="ghost"
                              onClick={() => handleInspectRoom(r.id)}
                            >
                              <Eye size={14} aria-hidden="true" />
                              {t('admin.rooms.viewBtn')}
                            </Button>
                            <Button
                              size="md"
                              variant="ghost"
                              onClick={() => setRoomToDelete(r)}
                              className="!text-danger hover:!bg-danger-soft"
                            >
                              <Trash size={14} aria-hidden="true" />
                              {t('admin.rooms.deleteBtn')}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── TAB 3: USERS MANAGEMENT ────────────────────────────────────── */}
        {tab === 'users' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface p-4">
              <div className="relative flex-1 min-w-[200px]">
                <MagnifyingGlass
                  size={16}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-3"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder={t('admin.users.searchPlaceholder')}
                  className="h-10 w-full rounded-field border border-line bg-bg pl-9 pr-3 text-sm text-ink focus:border-accent-text focus:outline-none"
                />
              </div>

              <select
                value={userStatusFilter}
                onChange={(e) =>
                  setUserStatusFilter(e.target.value as 'all' | 'active' | 'disabled')
                }
                className="h-10 rounded-field border border-line bg-bg px-3 text-sm text-ink"
              >
                <option value="all">{t('admin.users.allStatus')}</option>
                <option value="active">{t('admin.users.activeOnly')}</option>
                <option value="disabled">{t('admin.users.disabledOnly')}</option>
              </select>

              <span className="text-caption font-semibold text-ink-2">
                {t('admin.users.totalLabel', { count: usersTotal })}
              </span>
            </div>

            <div className="overflow-x-auto rounded-card border border-line bg-surface">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line bg-surface-2 text-caption font-semibold text-ink-2">
                  <tr>
                    <th className="px-4 py-3">{t('admin.users.colUsername')}</th>
                    <th className="px-4 py-3">{t('admin.users.colDisplayName')}</th>
                    <th className="px-4 py-3">{t('admin.users.colRole')}</th>
                    <th className="px-4 py-3">{t('admin.users.colStatus')}</th>
                    <th className="px-4 py-3">{t('admin.users.colLastLogin')}</th>
                    <th className="px-4 py-3 text-right">{t('admin.users.colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {users.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-ink-3">
                        {t('admin.users.empty')}
                      </td>
                    </tr>
                  ) : (
                    users.map((u) => (
                      <tr key={u.id} className="hover:bg-surface-2/60">
                        <td className="px-4 py-3 font-semibold text-ink">{u.username}</td>
                        <td className="px-4 py-3 text-ink-2">{u.display_name || '—'}</td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-caption font-semibold ${
                              u.role === 'ADMIN'
                                ? 'bg-accent-soft text-accent-text'
                                : 'bg-surface-2 text-ink-2'
                            }`}
                          >
                            {u.role}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`rounded-full px-2.5 py-0.5 text-caption font-semibold ${
                              u.is_active
                                ? 'bg-success-soft text-success'
                                : 'bg-danger-soft text-danger'
                            }`}
                          >
                            {u.is_active
                              ? t('admin.users.statusActive')
                              : t('admin.users.statusDisabled')}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-caption text-ink-3 whitespace-nowrap">
                          {u.last_login_at
                            ? formatShortDate(u.last_login_at)
                            : t('admin.users.neverLogin')}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <Button size="md" variant="ghost" onClick={() => openEditUser(u)}>
                              <PencilSimple size={14} aria-hidden="true" />
                              {t('admin.users.editBtn')}
                            </Button>
                            <Button
                              size="md"
                              variant="ghost"
                              onClick={() => setUserToDelete(u)}
                              className="!text-danger hover:!bg-danger-soft"
                            >
                              <Trash size={14} aria-hidden="true" />
                              {t('admin.users.deleteBtn')}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── TAB 4: PRODUCT FEEDBACK SUMMARY ─────────────────────────────── */}
        {tab === 'feedback' && (
          <AdminFeedbackTab
            summary={feedbackSummary}
            loading={feedbackLoading}
            onRefresh={() => void fetchFeedback()}
            onDelete={(item) => void handleDeleteFeedback(item)}
          />
        )}
      </main>

      {/* Room Detail Sheet */}
      <Sheet
        isOpen={roomDetailOpen && Boolean(roomDetail)}
        onClose={() => setRoomDetailOpen(false)}
        title={roomDetail ? t('admin.rooms.detailTitle', { code: roomDetail.code }) : ''}
        description={roomDetail ? roomDetail.title : ''}
        footer={
          roomDetail ? (
            <>
              <Button variant="ghost" onClick={() => setRoomDetailOpen(false)}>
                {t('common.close')}
              </Button>
              <Button
                variant="danger"
                onClick={() =>
                  setRoomToDelete({
                    id: roomDetail.id,
                    code: roomDetail.code,
                    title: roomDetail.title,
                    city: roomDetail.city,
                    status: roomDetail.status,
                    event_date: roomDetail.event_date,
                    member_count: roomDetail.members.length,
                    place_count: roomDetail.places.length,
                    vote_count: 0,
                    message_count: roomDetail.message_count,
                    online_connections: roomDetail.online_connections,
                    created_at: roomDetail.created_at,
                    updated_at: roomDetail.updated_at,
                  })
                }
              >
                {t('admin.rooms.deleteBtn')}
              </Button>
            </>
          ) : null
        }
      >
        {roomDetail && (
          <div className="space-y-4 pb-2">
            <p className="rounded-field bg-surface-2 px-3 py-2 text-caption text-ink-2">
              {t('admin.rooms.detailMeta', {
                date: roomDetail.event_date,
                schedules: roomDetail.schedule_count,
                messages: roomDetail.message_count,
                online: roomDetail.online_connections,
              })}
            </p>

            <div>
              <h4 className="mb-2 text-label font-semibold text-ink">
                {t('admin.rooms.detailMembers', { count: roomDetail.members.length })}
              </h4>
              {roomDetail.members.length === 0 ? (
                <p className="text-caption text-ink-3">{t('admin.rooms.detailNoMembers')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {roomDetail.members.map((m) => (
                    <li
                      key={m.id}
                      className="flex items-center justify-between rounded-field border border-line px-3 py-1.5 text-caption"
                    >
                      <span className="font-medium text-ink">
                        {m.nickname}{' '}
                        <span className="text-ink-3">({m.role})</span>
                      </span>
                      <span className="text-ink-3">{formatShortDate(m.joined_at)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <h4 className="mb-2 text-label font-semibold text-ink">
                {t('admin.rooms.detailPlaces', { count: roomDetail.places.length })}
              </h4>
              {roomDetail.places.length === 0 ? (
                <p className="text-caption text-ink-3">{t('admin.rooms.detailNoPlaces')}</p>
              ) : (
                <ul className="space-y-1.5">
                  {roomDetail.places.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-center justify-between gap-2 rounded-field border border-line px-3 py-1.5 text-caption"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink">{p.name}</p>
                        {p.address && <p className="truncate text-ink-3">{p.address}</p>}
                      </div>
                      <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 font-semibold text-ink-2">
                        {p.category} · {p.vote_count}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </Sheet>

      {/* Cleanup Rooms Sheet */}
      <Sheet
        isOpen={cleanupOpen}
        onClose={() => setCleanupOpen(false)}
        title={t('admin.rooms.cleanupTitle')}
        description={t('admin.rooms.cleanupDesc')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setCleanupOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="secondary"
              loading={cleanupBusy}
              onClick={() => handleRunCleanup(true)}
            >
              {t('admin.rooms.cleanupPreviewBtn')}
            </Button>
            {cleanupPreview && cleanupPreview.matched_count > 0 && (
              <Button
                variant="danger"
                loading={cleanupBusy}
                onClick={() => handleRunCleanup(false)}
              >
                {t('admin.rooms.cleanupExecuteBtn', { count: cleanupPreview.matched_count })}
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4 pb-2">
          <TextField
            label={t('admin.rooms.cleanupDaysLabel')}
            type="number"
            min="0"
            value={cleanupDays}
            onChange={(e) => {
              setCleanupDays(e.target.value);
              setCleanupPreview(null);
            }}
          />
          <label className="flex items-center gap-2 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={cleanupEmptyOnly}
              onChange={(e) => {
                setCleanupEmptyOnly(e.target.checked);
                setCleanupPreview(null);
              }}
              className="h-4 w-4 accent-accent"
            />
            <span>{t('admin.rooms.cleanupEmptyOnly')}</span>
          </label>
          {cleanupPreview && (
            <div className="rounded-field border border-line bg-surface-2 p-3 text-caption text-ink">
              <p className="font-semibold">
                {t('admin.rooms.cleanupPreviewResult', { count: cleanupPreview.matched_count })}
              </p>
              {cleanupPreview.room_codes.length > 0 && (
                <p className="mt-1 font-mono text-ink-2 break-all">
                  {cleanupPreview.room_codes.slice(0, 20).join(', ')}
                </p>
              )}
            </div>
          )}
        </div>
      </Sheet>

      {/* Edit User Sheet */}
      <Sheet
        isOpen={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={t('admin.users.editTitle')}
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditingUser(null)} disabled={savingUser}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" form="admin-edit-user-form" loading={savingUser}>
              {t('admin.users.saveBtn')}
            </Button>
          </>
        }
      >
        <form id="admin-edit-user-form" onSubmit={handleSaveUser} className="space-y-4 pb-2">
          <TextField
            label={t('admin.users.usernameLabel')}
            value={editUsername}
            onChange={(e) => setEditUsername(e.target.value)}
            maxLength={30}
            required
          />
          <TextField
            label={t('admin.users.displayNameLabel')}
            value={editDisplayName}
            onChange={(e) => setEditDisplayName(e.target.value)}
            maxLength={60}
          />
          <div className="grid grid-cols-2 gap-3">
            <TextField
              as="select"
              label={t('admin.users.roleLabel')}
              value={editRole}
              onChange={(e) => setEditRole(e.target.value as 'USER' | 'ADMIN')}
            >
              <option value="USER">USER</option>
              <option value="ADMIN">ADMIN</option>
            </TextField>
            <TextField
              as="select"
              label={t('admin.users.statusLabel')}
              value={editActive ? 'active' : 'disabled'}
              onChange={(e) => setEditActive(e.target.value === 'active')}
            >
              <option value="active">{t('admin.users.statusActive')}</option>
              <option value="disabled">{t('admin.users.statusDisabled')}</option>
            </TextField>
          </div>
          <TextField
            label={t('admin.users.newPasswordLabel')}
            placeholder={t('admin.users.newPasswordPlaceholder')}
            type="password"
            value={editPassword}
            onChange={(e) => setEditPassword(e.target.value)}
          />
          {userEditError && (
            <p role="alert" className="text-caption font-medium text-danger">
              {userEditError}
            </p>
          )}
        </form>
      </Sheet>

      {/* Confirm Delete Room */}
      <ConfirmSheet
        isOpen={Boolean(roomToDelete)}
        onClose={() => setRoomToDelete(null)}
        onConfirm={handleConfirmDeleteRoom}
        loading={deletingRoom}
        variant="danger"
        title={roomToDelete ? t('admin.rooms.confirmDeleteTitle', { code: roomToDelete.code }) : ''}
        description={
          roomToDelete ? t('admin.rooms.confirmDeleteDesc', { title: roomToDelete.title }) : ''
        }
        confirmLabel={t('admin.rooms.deleteBtn')}
      />

      {/* Confirm Delete User */}
      <ConfirmSheet
        isOpen={Boolean(userToDelete)}
        onClose={() => setUserToDelete(null)}
        onConfirm={handleConfirmDeleteUser}
        loading={deletingUser}
        variant="danger"
        title={
          userToDelete ? t('admin.users.confirmDeleteTitle', { name: userToDelete.username }) : ''
        }
        description={t('admin.users.confirmDeleteDesc')}
        confirmLabel={t('admin.users.deleteBtn')}
      />
    </div>
  );
};

export default AdminPage;
