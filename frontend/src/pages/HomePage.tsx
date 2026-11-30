import React, { useReducer } from 'react';
import { useTranslation } from 'react-i18next';
import '@fontsource/bricolage-grotesque/latin-800.css';
import '@fontsource/bricolage-grotesque/vietnamese-800.css';
import { CreateRoomModal, JoinRoomModal } from '../components/room';
import { AuthModal } from '../components/auth/AuthModal';
import { toast } from '../components/ui';
import { tokenStorage } from '../services/storage/tokenStorage';
import { useAuthStore } from '../store/useAuthStore';
import { LandingPage } from '../landing/LandingPage';
import { HOME_MODAL_INITIAL, homeModalReducer } from '../landing/shell/ctaState';

export interface HomePageProps {
  onNavigateToRoom: (roomId: string) => void;
}

/**
 * Trang chủ (gđ11): landing "Sài Gòn về đêm". Tạo phòng / Nhập mã / Vào lại phòng / Đăng nhập mở đúng modal thật của app.
 * Hero cũ (quả cầu gđ9) đã xoá ở cổng G2 (2026-11-27); gsap giữ cho `stage/reveal`.
 */
export const HomePage: React.FC<HomePageProps> = ({ onNavigateToRoom }) => {
  const { t } = useTranslation();
  const [modals, dispatch] = useReducer(homeModalReducer, HOME_MODAL_INITIAL);
  const savedRoomCode = tokenStorage.getRoomCode();
  const savedRoomId = tokenStorage.getRoomId();
  const currentUser = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const handleSignOut = async () => {
    await logout();
    toast.success(t('auth.logoutSuccess'));
  };

  const handleResume = () => {
    if (savedRoomId && tokenStorage.hasToken()) {
      onNavigateToRoom(savedRoomId);
      return;
    }
    dispatch({ type: 'resume', code: savedRoomCode });
  };

  return (
    <>
      <LandingPage
        onCreate={() => dispatch({ type: 'create' })}
        onJoin={() => dispatch({ type: 'join' })}
        onSignIn={() => dispatch({ type: 'auth' })}
        currentUser={currentUser}
        onSignOut={handleSignOut}
        resumeCode={savedRoomCode}
        onResume={handleResume}
      />

      <AuthModal
        isOpen={modals.modal === 'auth'}
        onClose={() => dispatch({ type: 'close' })}
      />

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
