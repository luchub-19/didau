import React, { useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import '@fontsource/bricolage-grotesque/latin-800.css';
import '@fontsource/bricolage-grotesque/vietnamese-800.css';
import { CreateRoomModal, JoinRoomModal } from '../components/room';
import { AuthModal } from '../components/auth/AuthModal';
import { toast } from '../components/ui';
import { tokenStorage, type RecentRoomEntry } from '../services/storage/tokenStorage';
import { useAuthStore } from '../store/useAuthStore';
import { LandingPage } from '../landing/LandingPage';
import { HOME_MODAL_INITIAL, homeModalReducer } from '../landing/shell/ctaState';

const PUBLIC_SIGN_IN_ENABLED = false;

export interface HomePageProps {
  onNavigateToRoom: (roomId: string, code: string | null) => void;
}

/**
 * Trang chủ (gđ11): landing "Sài Gòn về đêm". Tạo phòng / Nhập mã / Vào lại phòng mở đúng modal của app.
 */
export const HomePage: React.FC<HomePageProps> = ({ onNavigateToRoom }) => {
  const { t } = useTranslation();
  const [modals, dispatch] = useReducer(homeModalReducer, HOME_MODAL_INITIAL);
  const currentUser = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const recentRooms = tokenStorage.getRecentRooms(currentUser?.id ?? null);
  const savedRoomCode = recentRooms[0]?.roomCode ?? tokenStorage.getRoomCode();
  const savedRoomId = recentRooms[0]?.roomId || tokenStorage.getRoomId();

  const handleSignOut = async () => {
    await logout();
    toast.success(t('auth.logoutSuccess'));
  };

  const handleSelectRecentRoom = (entry: RecentRoomEntry) => {
    if (entry.roomId && entry.memberToken) {
      tokenStorage.setToken(entry.memberToken);
      tokenStorage.setRoomId(entry.roomId);
      tokenStorage.setRoomCode(entry.roomCode);
      onNavigateToRoom(entry.roomId, entry.roomCode);
      return;
    }
    if (entry.roomId && tokenStorage.hasToken() && tokenStorage.getRoomId() === entry.roomId) {
      onNavigateToRoom(entry.roomId, entry.roomCode);
      return;
    }
    dispatch({ type: 'resume', code: entry.roomCode });
  };

  const handleResume = () => {
    if (recentRooms.length > 0) {
      handleSelectRecentRoom(recentRooms[0]);
      return;
    }
    if (savedRoomId && tokenStorage.hasToken()) {
      onNavigateToRoom(savedRoomId, savedRoomCode);
      return;
    }
    dispatch({ type: 'resume', code: savedRoomCode });
  };

  return (
    <>
      <LandingPage
        onCreate={() => dispatch({ type: 'create' })}
        onJoin={() => dispatch({ type: 'join' })}
        onSignIn={PUBLIC_SIGN_IN_ENABLED ? () => dispatch({ type: 'auth' }) : undefined}
        currentUser={currentUser}
        onSignOut={handleSignOut}
        resumeCode={savedRoomCode}
        onResume={handleResume}
        recentRooms={recentRooms}
        onSelectRoom={handleSelectRecentRoom}
      />

      {PUBLIC_SIGN_IN_ENABLED && (
        <AuthModal
          isOpen={modals.modal === 'auth'}
          onClose={() => dispatch({ type: 'close' })}
        />
      )}

      <CreateRoomModal
        isOpen={modals.modal === 'create'}
        onClose={() => dispatch({ type: 'close' })}
        onSuccess={onNavigateToRoom}
      />

      <JoinRoomModal
        isOpen={modals.modal === 'join'}
        onClose={() => dispatch({ type: 'close' })}
        initialCode={modals.joinCode}
        onSuccess={onNavigateToRoom}
      />
    </>
  );
};
