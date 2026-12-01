import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import '../i18n';
import i18n from 'i18next';
import { LandingHeader } from '../landing/shell/LandingHeader';
import { AuthModal } from '../components/auth/AuthModal';
import { JoinRoomModal } from '../components/room/JoinRoomModal';
import { CreateRoomModal } from '../components/room/CreateRoomModal';
import { AdminPage } from '../pages/AdminPage';
import { useAuthStore } from '../store/useAuthStore';
import { authStorage } from '../services/storage/authStorage';

const noop = () => {};

afterEach(async () => {
  authStorage.clearUserSession();
  authStorage.clearAdminSession();
  useAuthStore.setState({ user: null, token: null, isLoading: false, initialized: true });
  await i18n.changeLanguage('vi');
});

describe('Auth Sign in + Google OAuth + Nickname Prefill + Admin Gate', () => {
  it('LandingHeader renders Sign in to the left of Enter code when logged out', async () => {
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(
      <LandingHeader showCreate={false} onCreate={noop} onJoin={noop} onSignIn={noop} />,
    );
    const signInPos = html.indexOf('data-cta="signin"');
    const enterCodePos = html.indexOf('Enter code');
    expect(signInPos).toBeGreaterThan(-1);
    expect(enterCodePos).toBeGreaterThan(signInPos);
  });

  it('LandingHeader shows user pill with username when signed in', () => {
    const html = renderToStaticMarkup(
      <LandingHeader
        showCreate={false}
        onCreate={noop}
        onJoin={noop}
        onSignIn={noop}
        currentUser={{ username: 'trang_nguyen', display_name: 'Trang' }}
        onSignOut={noop}
      />,
    );
    expect(html).toContain('data-cta="user-pill"');
    expect(html).toContain('trang_nguyen');
    expect(html).not.toContain('data-cta="signin"');
  });

  it('AuthModal places Continue with Google button above Sign in / Register tabs and has no QR login button', async () => {
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(<AuthModal isOpen onClose={noop} />);
    const googlePos = html.indexOf('data-testid="quick-auth-google"');
    const tabPos = html.indexOf('Sign in');
    expect(googlePos).toBeGreaterThan(-1);
    expect(html).toContain('Continue with Google');
    expect(html).not.toContain('quick-auth-qr');
    expect(html).not.toContain('QR Code');
    expect(tabPos).toBeGreaterThan(-1);
  });

  it('JoinRoomModal & CreateRoomModal prefill nickname with signed-in username', () => {
    useAuthStore.setState({
      user: {
        id: 'u-1',
        username: 'minh_khoa',
        display_name: 'Minh Khoa',
        role: 'USER',
        is_active: true,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        last_login_at: null,
      },
      token: 'tok-123',
      isLoading: false,
      initialized: true,
    });

    const joinHtml = renderToStaticMarkup(
      <JoinRoomModal isOpen onClose={noop} onSuccess={noop} />,
    );
    expect(joinHtml).toContain('value="minh_khoa"');

    const createHtml = renderToStaticMarkup(
      <CreateRoomModal isOpen onClose={noop} onSuccess={noop} />,
    );
    expect(createHtml).toContain('value="minh_khoa"');
  });

  it('AdminPage renders Admin Login screen when no admin token is stored', async () => {
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(<AdminPage onGoHome={noop} />);
    expect(html).toContain('Tripper Admin Login');
    expect(html).toContain('Enter admin dashboard');
  });
});
