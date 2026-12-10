import { TrendingUp, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';

interface ChatHeaderProps {
  onClose?: () => void;
}

const ChatHeader = ({ onClose }: ChatHeaderProps) => {
  const { t } = useTranslation();
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border bg-(--md-surface-container-high) px-5 py-4">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-(--md-prediction) text-(--md-on-prediction)">
          <TrendingUp className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold">{t("chat.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("chat.subtitle")}</p>
        </div>
      </div>
      {onClose && (
        <Button variant="text" size="icon" aria-label={t("chat.close")} onClick={onClose} className="h-9 w-9 shrink-0 rounded-full">
          <X aria-hidden="true" />
        </Button>
      )}
    </div>
  );
};

export default ChatHeader;
