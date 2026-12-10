import { useTranslation } from "react-i18next";

export interface Message {
  id: string;
  content: string;
  sender: 'user' | 'bot';
  timestamp: Date;
}

interface ChatMessageProps {
  message: Message;
}

const ChatMessage = ({ message }: ChatMessageProps) => {
  const { t, i18n } = useTranslation();
  const isBot = message.sender === 'bot';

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

      <div className={`max-w-[75%] ${isBot ? '' : 'text-right'}`}>
        <p className="sr-only">{isBot ? t("chat.botName") : t("chat.you")}</p>
        <div
          className={`whitespace-pre-wrap rounded-2xl px-4 py-3 text-left text-sm ${isBot
            ? 'rounded-bl-md bg-(--md-surface-container-high) text-foreground'
            : 'rounded-br-md bg-primary text-primary-foreground'}`}
        >
          {message.content}
        </div>
        <time className="mt-1 block px-1 text-xs text-muted-foreground" dateTime={message.timestamp.toISOString()}>
          {message.timestamp.toLocaleTimeString(i18n.resolvedLanguage, { hour: '2-digit', minute: '2-digit' })}
        </time>
      </div>
    </div>
  );
};

export default ChatMessage;
