import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Sheet, TextField, toast } from '../ui';
import { useAuthStore } from '../../store/useAuthStore';

export interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'login' | 'register';
}

const FORM_ID = 'auth-account-form';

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
  const usernameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setErrorMsg(null);
      setPassword('');
      setConfirmPassword('');
    }
  }, [isOpen, initialMode]);

  const mapAuthError = (err: unknown): string => {
    const code = (err as { code?: string } | null)?.code;
    if (code === 'INVALID_CREDENTIALS') return t('auth.errInvalidCredentials');
    if (code === 'USERNAME_TAKEN') return t('auth.errUsernameTaken');
    if (code === 'USERNAME_RESERVED') return t('auth.errUsernameReserved');
    if (code === 'ACCOUNT_DISABLED') return t('auth.errAccountDisabled');
    return t('auth.errGeneric');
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
