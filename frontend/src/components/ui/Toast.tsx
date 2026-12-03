import React, { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useToastStore, type ToastItem } from './toastStore';
import { CheckCircle, WarningCircle, XCircle, Info, X } from './Icon';

interface ToastCardProps {
  item: ToastItem;
  onDismiss: (id: string) => void;
}

const ToastCard: React.FC<ToastCardProps> = ({ item, onDismiss }) => {
  const { t } = useTranslation();
  const [isExiting, setIsExiting] = React.useState(false);

  const handleDismiss = React.useCallback(() => {
    if (isExiting) return;
    setIsExiting(true);
    setTimeout(() => {
      onDismiss(item.id);
    }, 160);
  }, [isExiting, item.id, onDismiss]);

  useEffect(() => {
    const duration = item.duration ?? 4000;
    if (duration > 0) {
      const timer = setTimeout(() => {
        handleDismiss();
      }, duration);
      return () => clearTimeout(timer);
    }
  }, [item.duration, handleDismiss]);

  const isError = item.type === 'error';

  let iconNode = <Info size={20} weight="fill" className="text-white flex-shrink-0" />;
  let toneClasses = 'bg-sky-600 text-white border-sky-400/60';
  let closeClasses = 'text-white/80 hover:text-white hover:bg-white/20';

  if (item.type === 'success') {
    iconNode = <CheckCircle size={20} weight="fill" className="text-white flex-shrink-0" />;
    toneClasses = 'bg-emerald-600 text-white border-emerald-400/60';
    closeClasses = 'text-white/80 hover:text-white hover:bg-white/20';
  } else if (item.type === 'error') {
    iconNode = <XCircle size={20} weight="fill" className="text-white flex-shrink-0" />;
    toneClasses = 'bg-rose-600 text-white border-rose-400/60';
    closeClasses = 'text-white/80 hover:text-white hover:bg-white/20';
  } else if (item.type === 'warning') {
    iconNode = <WarningCircle size={20} weight="fill" className="text-slate-950 flex-shrink-0" />;
    toneClasses = 'bg-amber-400 text-slate-950 border-amber-300';
    closeClasses = 'text-slate-900/75 hover:text-slate-950 hover:bg-slate-950/10';
  }

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      className={`pointer-events-auto w-full max-w-md px-4 py-3 rounded-card border shadow-xl flex items-center justify-between gap-3 ${toneClasses} ${
        isExiting ? 'toast-exit' : 'toast-enter'
      }`}
    >
      <div className="flex items-center gap-3 min-w-0 flex-1">
        {iconNode}
        <span className="text-label font-semibold leading-snug break-words">{item.message}</span>
      </div>
      <button
        type="button"
        aria-label={t('ui.close')}
        onClick={handleDismiss}
        className={`p-1 rounded-full pressable flex-shrink-0 transition-colors ${closeClasses}`}
      >
        <X size={16} weight="bold" />
      </button>
    </div>
  );
};

export const ToastViewport: React.FC = () => {
  const { t } = useTranslation();
  const storeToasts = useToastStore((state) => state.toasts);
  const toasts = typeof window === 'undefined' ? useToastStore.getState().toasts : storeToasts;
  const removeToast = useToastStore((state) => state.removeToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-label={t('ui.notifications')}
      className="fixed top-16 left-0 right-0 z-toast pointer-events-none flex flex-col items-center gap-2 px-4"
    >
      {toasts.map((item) => (
        <ToastCard key={item.id} item={item} onDismiss={removeToast} />
      ))}
    </div>
  );
};
