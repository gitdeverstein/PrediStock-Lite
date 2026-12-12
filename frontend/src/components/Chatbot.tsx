import { useState, useRef, useEffect } from 'react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { MessageCircle, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useHideOnScroll } from '@/hooks/useHideOnScroll';
import { cn } from '@/lib/utils';
import { sendChatMessage } from '@/services/chatbotService';
import ChatHeader from './ChatHeader';
import ChatMessage, { Message } from './ChatMessage';
import ChatInput from './ChatInput';

const Chatbot = ({ open: isOpen, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) => {
  const { t } = useTranslation();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const close = () => { onOpenChange(false); triggerRef.current?.focus(); };
  useEffect(() => { if (isOpen) panelRef.current?.focus(); }, [isOpen]);
  // The button steps aside while the page scrolls down, so it does not sit on the content being read.
  const scrolledAway = useHideOnScroll() && !isOpen;
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      content: t("chat.welcome"),
      sender: 'bot',
      timestamp: new Date(),
    },
  ]);
  const [isLoading, setIsLoading] = useState(false);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  // Une réponse plus haute que le panneau est montrée depuis son début : la première phrase est la réponse.
  useEffect(() => {
    const viewport = scrollAreaRef.current?.querySelector('[data-radix-scroll-area-viewport]');
    const last = viewport?.querySelector('[role=log]')?.lastElementChild;
    if (!viewport || !last) return;
    const lastTop = last.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop;
    viewport.scrollTop = isLoading ? viewport.scrollHeight : Math.min(viewport.scrollHeight, lastTop);
  }, [messages, isLoading]);

  const handleSendMessage = async (content: string) => {
    const userMessage: Message = {
      id: Date.now().toString(),
      content,
      sender: 'user',
      timestamp: new Date(),
    };

    setMessages(prev => [...prev, userMessage]);
    setIsLoading(true);

    // Send message to backend
    try {
      const response = await sendChatMessage(content, messages.slice(-10).map(turn => ({ role: turn.sender === 'user' ? 'user' : 'assistant', content: turn.content.slice(0, 2000) })));
      
      if (response.success) {
        const botMessage: Message = {
          id: (Date.now() + 1).toString(),
          content: response.data,
          sender: 'bot',
          timestamp: new Date(),
          reply: response.reply,
        };
        
        setMessages(prev => [...prev, botMessage]);
      } else {
        // Handle error response
        const errorMessage: Message = {
          id: (Date.now() + 1).toString(),
          content: response.error || t("chat.failed"),
          sender: 'bot',
          timestamp: new Date(),
        };
        
        setMessages(prev => [...prev, errorMessage]);
      }
    } catch (error) {
      console.error('Error details:', error);
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        content: error instanceof Error ? error.message : t("chat.error"),
        sender: 'bot',
        timestamp: new Date(),
      };
      
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <>
      {/* Floating toggle button */}
      <Button
        ref={triggerRef}
        onClick={() => onOpenChange(!isOpen)}
        className={cn(
          "fixed bottom-6 right-6 z-50 h-14 w-14 rounded-2xl bg-(--md-prediction) p-0 text-(--md-on-prediction) shadow-lg hover:bg-(--md-prediction)",
          "transition-[transform,opacity] duration-200 ease-[var(--md-ease-standard)] motion-reduce:transition-none",
          // Keyboard focus brings it back even while hidden.
          scrolledAway && "pointer-events-none translate-y-24 opacity-0 focus-visible:pointer-events-auto focus-visible:translate-y-0 focus-visible:opacity-100",
        )}
        aria-label={isOpen ? t("shell.assistantClose") : t("shell.assistantOpen")}
        aria-expanded={isOpen}
        aria-controls="chat-panel"
      >
        {isOpen ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
      </Button>

      {/* Chatbot window */}
      {isOpen && (
        <div id="chat-panel" ref={panelRef} role="region" aria-label={t("chat.region")} tabIndex={-1} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }} className="fixed bottom-24 right-4 z-50 flex h-[600px] max-h-[calc(100dvh-8rem)] w-[min(500px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl outline-none sm:right-6">
          <ChatHeader onClose={close} />
          
          <ScrollArea ref={scrollAreaRef} className="flex-1 p-4 [&_[data-radix-scroll-area-viewport]>div]:!block">
            {/* role=log : les lecteurs d'écran annoncent chaque nouveau message, sans relire l'historique. */}
            <div role="log" aria-label={t("chat.region")} className="space-y-4">
              {messages.map((message, index) => (
                <ChatMessage
                  key={message.id}
                  message={message}
                  interactive={index === messages.length - 1 && !isLoading}
                  onSend={handleSendMessage}
                  onNavigate={() => onOpenChange(false)}
                />
              ))}
            </div>
            {/* Hors du journal : une zone d'annonce imbriquée serait lue deux fois ou pas du tout. */}
            <div role="status">
              {isLoading && (
                <div className="mt-4 flex gap-3">
                  <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-(--md-prediction) text-xs font-semibold text-(--md-on-prediction)">AI</span>
                  <div className="rounded-2xl rounded-bl-md bg-(--md-surface-container-high) px-4 py-3">
                    <span className="sr-only">{t("chat.typing")}</span>
                    <div aria-hidden="true" className="flex gap-1">
                      {[0, 150, 300].map(delay => (
                        <span key={delay} className="size-2 animate-pulse rounded-full bg-muted-foreground motion-reduce:animate-none" style={{ animationDelay: `${delay}ms` }} />
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </ScrollArea>

          <ChatInput onSendMessage={handleSendMessage} isLoading={isLoading} />
        </div>
      )}
    </>
  );
};

export default Chatbot;