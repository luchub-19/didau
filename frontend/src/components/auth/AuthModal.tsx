import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Sheet, TextField, toast } from '../ui';
import { authApi } from '../../services/api/authApi';
import { useAuthStore } from '../../store/useAuthStore';

export interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'login' | 'register';
}

const FORM_ID = 'auth-account-form';

const GoogleGMark: React.FC = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" className="shrink-0">
    <path
      fill="#4285F4"
      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.1.74-2.51 1.18-4.22 1.18-3.25 0-6-2.19-6.98-5.14H1.02v3.14C3.03 21.17 7.19 24 12 24Z"
    />
    <path
      fill="#FBBC05"
      d="M5.02 14.03a7.2 7.2 0 0 1 0-4.06V6.83H1.02a11.98 11.98 0 0 0 0 10.34l4-3.14Z"
    />
    <path
      fill="#EA4335"
      d="M12 4.83c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.07 1.19 15.3 0 12 0 7.19 0 3.03 2.83 1.02 6.83l4 3.14c.98-2.95 3.73-5.14 6.98-5.14Z"
    />
  </svg>
);

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'login',
}) => {
  const { t } = useTranslation();
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);
  const isLoading = useAuthStore((s) => s.isLoading);

  const [mode, setMode] = useState<'login' | 'register'>(initialMode);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [googleNotice, setGoogleNotice] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState<boolean | null>(null);

  const usernameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setErrorMsg(null);
    setGoogleNotice(null);
    setPassword('');
    setConfirmPassword('');

    let active = true;
    authApi
      .getProviders()
      .then((res) => {
        if (active) setGoogleEnabled(res.google_enabled);
      })
      .catch(() => {
        if (active) setGoogleEnabled(null);
      });
    return () => {
      active = false;
    };
  }, [isOpen, initialMode]);

  const mapAuthError = (err: unknown): string => {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'INVALID_CREDENTIALS') return t('auth.errInvalidCredentials');
    if (code === 'GOOGLE_ACCOUNT_ONLY') return t('auth.errGoogleOnly');
    if (code === 'USERNAME_TAKEN') return t('auth.errUsernameTaken');
    if (code === 'USERNAME_RESERVED') return t('auth.errUsernameReserved');
    if (code === 'ACCOUNT_DISABLED') return t('auth.errAccountDisabled');
    return t('auth.errGeneric');
  };

  const handleGoogleClick = async () => {
    setErrorMsg(null);
    setGoogleNotice(null);
    let enabled = googleEnabled;
    if (enabled === null) {
      try {
        const res = await authApi.getProviders();
        enabled = res.google_enabled;
        setGoogleEnabled(enabled);
      } catch {
        enabled = false;
      }
    }
    if (!enabled) {
      setGoogleNotice(t('auth.googleNotConfigured'));
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.assign(authApi.getGoogleLoginUrl(window.location.origin));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setErrorMsg(null);

    const cleanUser = username.trim();
    if (cleanUser.length < 2 || cleanUser.length > 30) {
      setErrorMsg(t('auth.errUsernameShort'));
      return;
    }
    if (password.length < 4) {
      setErrorMsg(t('auth.errPasswordShort'));
      return;
    }
    if (mode === 'register' && password !== confirmPassword) {
      setErrorMsg(t('auth.errPasswordMismatch'));
      return;
    }

    try {
      if (mode === 'login') {
        const user = await login({ username: cleanUser, password });
        toast.success(t('auth.loginSuccess', { name: user.username }));
      } else {
        const user = await register({
          username: cleanUser,
          password,
        });
        toast.success(t('auth.registerSuccess', { name: user.username }));
      }
      setPassword('');
      setConfirmPassword('');
      onClose();
    } catch (err: unknown) {
      setErrorMsg(mapAuthError(err));
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={mode === 'login' ? t('auth.signInTitle') : t('auth.signUpTitle')}
      description={t('auth.guestNote')}
      initialFocusRef={usernameRef}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isLoading}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} loading={isLoading}>
            {mode === 'login' ? t('auth.submitLogin') : t('auth.submitRegister')}
          </Button>
        </>
      }
    >
      {/* Nút đăng nhập nhanh bằng Google ở phía trên */}
      <button
        type="button"
        data-testid="quick-auth-google"
        title={t('auth.quickGoogleTitle')}
        onClick={() => void handleGoogleClick()}
        className="inline-flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-[10px] border border-line bg-surface-2 px-4 text-label font-semibold text-ink transition-colors hover:border-ink-3/50 hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
      >
        <GoogleGMark />
        <span>{t('auth.quickGoogleLabel')}</span>
      </button>

      {googleNotice && (
        <p
          role="status"
          className="mt-2.5 rounded-field border border-warning/30 bg-warning-soft/50 px-3 py-2 text-caption text-ink"
        >
          {googleNotice}
        </p>
      )}

      <div className="my-3.5 flex items-center gap-3 text-caption text-ink-3">
        <span className="h-px flex-1 bg-line" aria-hidden="true" />
        <span>{t('auth.orDivider')}</span>
        <span className="h-px flex-1 bg-line" aria-hidden="true" />
      </div>

      <div className="mb-4 grid grid-cols-2 gap-1 rounded-field border border-line bg-surface-2 p-1">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setErrorMsg(null);
          }}
          className={`min-h-[38px] rounded-[10px] text-label font-semibold transition-colors ${
            mode === 'login'
              ? 'bg-surface text-ink shadow-sm'
              : 'text-ink-2 hover:text-ink'
          }`}
        >
          {t('auth.tabLogin')}
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setErrorMsg(null);
          }}
          className={`min-h-[38px] rounded-[10px] text-label font-semibold transition-colors ${
            mode === 'register'
              ? 'bg-surface text-ink shadow-sm'
              : 'text-ink-2 hover:text-ink'
          }`}
        >
          {t('auth.tabRegister')}
        </button>
      </div>

      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4 pb-2" noValidate>
        <TextField
          ref={usernameRef}
          label={t('auth.usernameLabel')}
          placeholder={t('auth.usernamePlaceholder')}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          maxLength={30}
          autoComplete="username"
          required
        />

        <TextField
          label={t('auth.passwordLabel')}
          placeholder={t('auth.passwordPlaceholder')}
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          maxLength={128}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          required
        />

        {mode === 'register' && (
          <TextField
            label={t('auth.confirmPasswordLabel')}
            placeholder={t('auth.confirmPasswordPlaceholder')}
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            maxLength={128}
            autoComplete="new-password"
            required
          />
        )}

        {errorMsg && (
          <p role="alert" className="text-caption font-medium text-danger">
            {errorMsg}
          </p>
        )}

        <div className="pt-1 text-center">
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'login' ? 'register' : 'login');
              setErrorMsg(null);
            }}
            className="text-caption font-semibold text-accent-text hover:underline"
          >
            {mode === 'login' ? t('auth.switchToRegister') : t('auth.switchToLogin')}
          </button>
        </div>
      </form>
    </Sheet>
  );
};
