import { TrendingUp, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { ADMIN_ROLE } from '@/components/RequireAdmin';
import { AI_SETTINGS_ANCHOR } from '@/components/settings/LlmSettings';
import { useAuth } from '@/contexts/auth-context';
import { useLlmConfig } from '@/hooks/useLlmConfig';

interface ChatHeaderProps {
  onClose?: () => void;
}

const ChatHeader = ({ onClose }: ChatHeaderProps) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const isAdmin = user?.role === ADMIN_ROLE;
  // Indicateur réservé aux administrateurs : la configuration (modèle, fournisseur) ne leur est montrée qu'à eux.
  const { data: ai } = useLlmConfig(isAdmin);
  const aiStatus = !ai ? null : !ai.configured ? 'notConfigured' : ai.chatActive ? 'active' : ai.assignments.chat ? 'off' : 'chooseModel';
  return (
    <div className="flex items-center justify-between gap-3 border-b border-border bg-(--md-surface-container-high) px-5 py-4">
      <div className="flex min-w-0 items-center gap-3">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-(--md-prediction) text-(--md-on-prediction)">
          <TrendingUp className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="font-semibold">{t("chat.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("chat.subtitle")}</p>
          {aiStatus && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t(`chat.ai.${aiStatus}`, { model: ai?.assignments.chat?.model })}{" "}
              <Link to={`/settings#${AI_SETTINGS_ANCHOR}`} onClick={onClose} className="font-medium text-(--md-primary) underline underline-offset-2">{t("chat.ai.configure")}</Link>
            </p>
          )}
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
