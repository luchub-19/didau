import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { JoinRoomModal } from '../components/room';
import { ArrowLeft, Button, EmptyState, IconButton, Info } from '../components/ui';

interface RoomJoinPageProps {
  code: string;
  onGoHome: () => void;
  onSuccess: (roomId: string, code: string) => void;
}

export function RoomJoinPage({ code, onGoHome, onSuccess }: RoomJoinPageProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(true);

  return (
    <div className="min-h-dvh bg-bg flex flex-col">
      <header className="bg-surface border-b border-line h-14 px-4 flex items-center">
        <IconButton icon={<ArrowLeft size={20} />} aria-label={t('common.back')} onClick={onGoHome} />
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <EmptyState
          icon={<Info size={28} aria-hidden="true" />}
          title={t('room.notJoined.title')}
          description={t('room.notJoined.desc')}
          action={
            <div className="flex gap-3">
              <Button variant="secondary" onClick={onGoHome}>
                {t('common.back')}
              </Button>
              <Button variant="primary" onClick={() => setIsOpen(true)}>
                {t('room.notJoined.enterCode')}
              </Button>
            </div>
          }
        />
      </main>

      <JoinRoomModal isOpen={isOpen} onClose={() => setIsOpen(false)} onSuccess={onSuccess} initialCode={code} />
    </div>
  );
}
