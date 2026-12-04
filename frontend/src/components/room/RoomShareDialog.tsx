import { useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, Copy, Sheet, TextField } from '../ui';
import { buildInviteUrl, copyText } from './shareRoom';

interface RoomShareDialogProps {
  roomId: string;
  code: string;
  title: string;
  children: (open: () => void) => ReactNode;
}

export function RoomShareDialog({ roomId, code, title, children }: RoomShareDialogProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const linkField = useRef<HTMLInputElement>(null);
  const url = buildInviteUrl(roomId, code);
  const hostname = typeof window === 'undefined' ? '' : window.location?.hostname ?? '';
  const localOnly = ['localhost', '127.0.0.1', '[::1]'].includes(hostname) || hostname.endsWith('.localhost');

  const copyLink = async () => {
    const copied = await copyText(url, t('room.linkCopied'), t('invite.copyFailed'));
    if (!copied) {
      linkField.current?.focus();
      linkField.current?.select();
    }
  };

  return (
    <>
      {children(() => setOpen(true))}
      <Sheet isOpen={open} onClose={() => setOpen(false)} title={t('room.share')} description={title}>
        <div className="space-y-4 pb-3">
          <div className="space-y-2">
            <TextField
              ref={linkField}
              label={t('invite.linkLabel')}
              value={url}
              readOnly
              onFocus={(event) => event.currentTarget.select()}
              className="!bg-surface-2 text-ellipsis"
              hint={localOnly ? t('invite.localLinkHint') : undefined}
            />
            <Button fullWidth leftIcon={<Copy size={18} aria-hidden="true" />} onClick={() => void copyLink()}>
              {t('invite.copyLink')}
            </Button>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
            <div>
              <p className="text-caption text-ink-2">{t('invite.codeLabel')}</p>
              <p className="text-label font-semibold tracking-wider text-ink tabular-nums">{code}</p>
            </div>
            <Button variant="secondary" onClick={() => void copyText(code, t('room.codeCopied'), t('invite.copyFailed'))}>
              {t('invite.copyCode')}
            </Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}
