import { useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { ArrowUpRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHAT_VISIBLE_ROWS, formatChatCell, isNumericColumn, splitReplyText } from "@/lib/chat-format";
import { cn } from "@/lib/utils";
import type { ChatOption, ChatReply } from "@/services/chatbotService";

export interface Message {
  id: string;
  content: string;
  sender: 'user' | 'bot';
  timestamp: Date;
  /** Réponse structurée du moteur local, quand le serveur en renvoie une. */
  reply?: ChatReply;
}

interface ChatMessageProps {
  message: Message;
  /** Seul le dernier message propose des boutons actifs : une précision ancienne n'a plus de sens. */
  interactive?: boolean;
  onSend?: (text: string) => void;
  /** Appelé quand un lien de la réponse quitte la page (ferme le panneau). */
  onNavigate?: () => void;
}

const BUBBLE = "rounded-2xl px-4 py-3 text-left text-sm";

function OptionButtons({ title, options, disabled, onSend }: {
  title: string; options: ChatOption[]; disabled: boolean; onSend?: (text: string) => void;
}) {
  if (options.length === 0) return null;
  return (
    <div role="group" aria-label={title} className="mt-2 flex flex-wrap gap-2">
      {options.map(option => (
        <Button
          key={option.message}
          type="button"
          variant="outlined"
          size="sm"
          disabled={disabled || !onSend}
          onClick={() => onSend?.(option.message)}
          className="h-auto max-w-full whitespace-normal rounded-2xl px-3 py-1.5 text-left"
        >
          {option.label}
        </Button>
      ))}
    </div>
  );
}

function ResultTable({ reply }: { reply: ChatReply }) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const total = reply.rows.length;
  const shown = expanded ? reply.rows : reply.rows.slice(0, CHAT_VISIBLE_ROWS);
  const hidden = total - CHAT_VISIBLE_ROWS;

  // Une seule valeur (ex. un total) : une ligne « libellé : valeur » vaut mieux qu'un tableau 1 × 1.
  if (total === 1 && reply.columns.length === 1) {
    return (
      <p className="mt-2 font-medium">
        {reply.columns[0]} : <span className="tabular-nums">{formatChatCell(reply.columnKeys[0], reply.rows[0][0] ?? null)}</span>
      </p>
    );
  }

  return (
    <div className="mt-3">
      {/* Zone défilante focalisable : un utilisateur au clavier peut faire défiler un tableau large. */}
      <div role="region" tabIndex={0} aria-label={t("chat.tableRegion")} className="overflow-x-auto rounded-lg border border-border bg-card">
        <table className="w-full border-collapse text-xs">
          <caption className="sr-only">{t("chat.tableCaption", { count: total })}</caption>
          <thead>
            <tr className="bg-(--md-surface-container-highest)">
              {reply.columns.map((label, column) => (
                <th
                  key={reply.columnKeys[column] || label}
                  scope="col"
                  className={cn("whitespace-nowrap px-2 py-2 font-medium text-muted-foreground sm:px-3", isNumericColumn(reply.columnKeys[column]) ? "text-right" : "text-left")}
                >
                  {label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => (
              <tr key={index} className="border-t border-border">
                {reply.columns.map((label, column) => {
                  const key = reply.columnKeys[column];
                  const text = formatChatCell(key, row[column] ?? null);
                  return column === 0 && !isNumericColumn(key)
                    ? <th key={label} scope="row" className="max-w-[8rem] break-words px-2 py-2 text-left font-medium sm:max-w-[14rem] sm:px-3">{text}</th>
                    : <td key={label} className={cn("px-2 py-2 sm:px-3",isNumericColumn(key) ? "whitespace-nowrap text-right tabular-nums" : "text-left")}>{text}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {hidden > 0 && (
        <Button type="button" variant="text" size="sm" aria-expanded={expanded} onClick={() => setExpanded(value => !value)} className="mt-1">
          {expanded ? t("chat.showLess") : t("chat.showMore", { count: hidden })}
        </Button>
      )}
      {reply.truncated && (
        <p className="mt-1 px-1 text-xs text-muted-foreground">{t("chat.truncated", { count: total })}</p>
      )}
    </div>
  );
}

function sourceLabel(reply: ChatReply, t: TFunction, language: string): string | null {
  if (!reply.source) return null;
  const date = reply.asOf ? new Date(reply.asOf) : null;
  const shown = date && Number.isFinite(date.getTime()) ? date.toLocaleString(language === "en" ? "en-US" : "fr-FR") : "";
  return t("chat.source", { source: reply.source, date: shown });
}

const ChatMessage = ({ message, interactive = false, onSend, onNavigate }: ChatMessageProps) => {
  const { t, i18n } = useTranslation();
  const isBot = message.sender === 'bot';
  const reply = isBot ? message.reply : undefined;
  const split = reply ? splitReplyText(reply.text) : null;
  // Le tableau et les boutons remplacent les puces du texte ; sans elles, le texte est la réponse entière.
  const text = split ? split.head : message.content;
  const hasTable = !!reply && split?.hadBullets === true && reply.kind === 'facts' && reply.rows.length > 0;
  const source = reply ? sourceLabel(reply, t, i18n.resolvedLanguage ?? "fr") : null;

  return (
    <div className={`flex gap-3 ${isBot ? '' : 'flex-row-reverse'}`}>
      <span
        aria-hidden="true"
        className={`grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold ${isBot
          ? 'bg-(--md-prediction) text-(--md-on-prediction)'
          : 'bg-(--md-primary-container) text-(--md-on-primary-container)'}`}
      >
        {isBot ? 'AI' : t("chat.you").slice(0, 1)}
      </span>

      <div className={cn("min-w-0", hasTable ? "max-w-[calc(100%-2.75rem)]" : "max-w-[75%]", !isBot && "text-right")}>
        <p className="sr-only">{isBot ? t("chat.botName") : t("chat.you")}</p>
        <div
          className={`${BUBBLE} ${isBot
            ? 'rounded-bl-md bg-(--md-surface-container-high) text-foreground'
            : 'rounded-br-md bg-primary text-primary-foreground'}`}
        >
          {text && <p className="whitespace-pre-wrap">{text}</p>}
          {reply && hasTable && <ResultTable reply={reply} />}
          {reply?.link && (
            <Button asChild variant="text" size="sm" className="mt-1 -ml-3">
              <Link to={reply.link} onClick={onNavigate}>
                {t("chat.openPage")}
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </Button>
          )}
          {reply && (
            <>
              <OptionButtons title={t("chat.choicesTitle")} options={reply.choices} disabled={!interactive} onSend={onSend} />
              <OptionButtons title={t("chat.suggestionsTitle")} options={reply.suggestions} disabled={!interactive} onSend={onSend} />
            </>
          )}
        </div>
        <time className="mt-1 block px-1 text-xs text-muted-foreground" dateTime={message.timestamp.toISOString()}>
          {message.timestamp.toLocaleTimeString(i18n.resolvedLanguage, { hour: '2-digit', minute: '2-digit' })}
          {source && <> · {source}</>}
        </time>
      </div>
    </div>
  );
};

export default ChatMessage;
