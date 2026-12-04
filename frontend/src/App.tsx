import React, { Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import './i18n';
import { Coffee, WarningCircle } from './components/ui/Icon';
import { HomePage } from './pages/HomePage';
import { RoomJoinPage } from './pages/RoomJoinPage';
import { RoomPage } from './pages/RoomPage';
import { coldStartManager, type ColdStartState } from './services/api/coldStart';
import { authApi } from './services/api/authApi';
import { tokenStorage } from './services/storage/tokenStorage';
import { useAuthStore } from './store/useAuthStore';
import { Button, ToastViewport, toast } from './components/ui';
import { StyleGuide } from './dev/StyleGuide';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { buildRoomPath, findSavedRoomSession, parseRoomRoute, type RoomRoute } from './room/roomLink';

const AdminPage = React.lazy(() => import('./pages/AdminPage'));
const FeedbackPage = React.lazy(() => import('./pages/FeedbackPage'));

function isAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname;
  return path === '/admin' || path.startsWith('/admin/');
}

function isFeedbackPath(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname;
  return path === '/feedback' || path.startsWith('/feedback/');
}

function readRoomRoute(): RoomRoute | null {
  if (typeof window === 'undefined') return null;
  return parseRoomRoute(window.location.pathname, window.location.search);
}

function getInitialColdStartState(): ColdStartState {
  let initial: ColdStartState = { status: 'idle', message: '' };
  const unsub = coldStartManager.subscribe((s) => {
    initial = s;
  });
  unsub();
  return initial;
}

export default function App(): React.ReactElement {
  const { t } = useTranslation();
  const [roomRoute, setRoomRoute] = useState(readRoomRoute);
  const [adminMode, setAdminMode] = useState<boolean>(() => isAdminPath());
  const [feedbackMode, setFeedbackMode] = useState<boolean>(() => isFeedbackPath());
  const [coldStart, setColdStart] = useState<ColdStartState>(() =>
    getInitialColdStartState(),
  );
  const userId = useAuthStore((state) => state.user?.id);
  const unresolvedCode = roomRoute?.roomId === null ? roomRoute.code : '';
  const savedRoom = unresolvedCode ? findSavedRoomSession(unresolvedCode, userId) : undefined;
  const savedRoomId = savedRoom?.roomId;
  const savedToken = savedRoom?.memberToken;

  useEffect(() => {
    if (!savedRoomId || !savedToken) return;
    tokenStorage.setToken(savedToken);
    tokenStorage.setRoomId(savedRoomId);
    tokenStorage.setRoomCode(unresolvedCode);
    setRoomRoute({ roomId: savedRoomId, code: unresolvedCode });
  }, [savedRoomId, savedToken, unresolvedCode]);

  useEffect(() => {
    const unsub = coldStartManager.subscribe(setColdStart);
    return unsub;
  }, []);

  useEffect(() => {
    const runBoot = async () => {
      await useAuthStore.getState().hydrate();

      if (typeof window !== 'undefined' && !isAdminPath()) {
        try {
          const key = 'tripper_visit_tracked';
          if (!window.sessionStorage.getItem(key)) {
            window.sessionStorage.setItem(key, '1');
            void authApi.trackVisit();
          }
        } catch {
          // ignore storage errors
        }

        const params = new URLSearchParams(window.location.search);
        const oauthCode = params.get('oauth_code');
        const oauthError = params.get('oauth_error');

        if (oauthCode || oauthError) {
          params.delete('oauth_code');
          params.delete('oauth_error');
          const qs = params.toString();
          const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`;
          window.history.replaceState(null, '', cleanUrl);
        }

        if (oauthError) {
          if (oauthError === 'disabled') {
            toast.error(t('auth.errAccountDisabled'));
          } else {
            toast.error(t('auth.googleCancelled'));
          }
        } else if (oauthCode) {
          try {
            const user = await useAuthStore.getState().exchangeGoogleCode(oauthCode);
            toast.success(t('auth.googleSuccess', { name: user.username }));
          } catch {
            toast.error(t('auth.googleCancelled'));
          }
        }
      }
    };

    void runBoot();
  }, [t]);

  useEffect(() => {
    const handlePopState = () => {
      const nextRoute = readRoomRoute();
      setRoomRoute((current) => {
        // Các tab trong cùng phòng cũng dùng lịch sử trình duyệt.
        if (nextRoute && !nextRoute.roomId && current?.roomId && nextRoute.code === current.code.toUpperCase()) {
          return current;
        }
        return nextRoute;
      });
      setAdminMode(isAdminPath());
      setFeedbackMode(isFeedbackPath());
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const handleNavigateToRoom = (roomId: string, code: string | null) => {
    setAdminMode(false);
    setFeedbackMode(false);
    setRoomRoute({ roomId, code: code ?? '' });
    window.history.pushState(null, '', buildRoomPath(roomId, code));
  };

  const handleJoinFromLink = (roomId: string, code: string) => {
    if (roomRoute?.roomId !== roomId && roomRoute?.code.toUpperCase() !== code.toUpperCase()) {
      handleNavigateToRoom(roomId, code);
      return;
    }

    const url = new URL(window.location.href);
    url.pathname = buildRoomPath(roomId, code);
    url.searchParams.delete('code');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
    setRoomRoute({ roomId, code });
  };

  const handleGoHome = () => {
    setAdminMode(false);
    setFeedbackMode(false);
    setRoomRoute(null);
    window.history.pushState(null, '', '/');
  };

  const handleBackFromFeedback = (returnPath: string) => {
    setFeedbackMode(false);
    setAdminMode(false);
    window.history.pushState(null, '', returnPath || '/');
    setRoomRoute(readRoomRoute());
  };

  if (coldStart.status === 'error') {
    return (
      <div className="min-h-screen min-h-dvh bg-bg flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 mb-4 rounded-2xl bg-danger-soft flex items-center justify-center text-danger">
          <WarningCircle size={32} aria-hidden="true" />
        </div>
        <h2 className="text-xl font-bold text-ink mb-2">{t('app.coldStart.errorTitle')}</h2>
        <p className="text-sm text-ink-2 max-w-sm mb-6">
          {t('app.coldStart.errorDesc')}
        </p>
        <Button onClick={() => window.location.reload()}>{t('common.retry')}</Button>
      </div>
    );
  }

  if (coldStart.status === 'waking') {
    return (
      <div className="min-h-screen min-h-dvh bg-bg flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 mb-4 rounded-2xl bg-accent-soft flex items-center justify-center text-accent-text">
          <Coffee size={32} aria-hidden="true" />
        </div>
        <h2 className="text-xl font-bold text-ink mb-2">
          {t('app.coldStart.wakingTitle')}
        </h2>
        <p className="text-sm text-ink-2 max-w-sm mb-6">
          {t('app.coldStart.wakingDesc')}
        </p>
        <div className="flex items-center gap-2 text-xs text-accent-text font-medium">
          <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
          <span>{t('app.coldStart.retrying')}</span>
        </div>
      </div>
    );
  }

  let mainContent: React.ReactElement;
  if (import.meta.env.DEV && typeof window !== 'undefined' && window.location.pathname === '/_styleguide') {
    mainContent = <StyleGuide />;
  } else if (adminMode) {
    mainContent = (
      <Suspense fallback={<div className="min-h-dvh bg-bg" />}>
        <AdminPage onGoHome={handleGoHome} />
      </Suspense>
    );
  } else if (feedbackMode) {
    mainContent = (
      <Suspense fallback={<div className="min-h-dvh bg-bg" />}>
        <FeedbackPage onBackToExport={handleBackFromFeedback} onGoHome={handleGoHome} />
      </Suspense>
    );
  } else if (roomRoute?.roomId) {
    mainContent = (
      <RoomPage
        key={roomRoute.roomId}
        roomId={roomRoute.roomId}
        inviteCode={roomRoute.code}
        onGoHome={handleGoHome}
        onJoinSuccess={handleJoinFromLink}
      />
    );
  } else if (roomRoute) {
    mainContent = savedRoom ? <div className="min-h-dvh bg-bg" /> : (
      <RoomJoinPage key={roomRoute.code} code={roomRoute.code} onGoHome={handleGoHome} onSuccess={handleJoinFromLink} />
    );
  } else {
    mainContent = <HomePage onNavigateToRoom={handleNavigateToRoom} />;
  }

  return (
    <ErrorBoundary>
      {mainContent}
      <ToastViewport />
    </ErrorBoundary>
  );
}
