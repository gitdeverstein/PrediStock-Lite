import { useState, useRef, useEffect } from 'react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Button } from '@/components/ui/button';
import { MessageCircle, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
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
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      content: "Bonjour ! Je suis l'assistant IA de prévision. Demandez-moi une recommandation pour un produit à une date donnée. Ex : \"Que faire pour la Banane le 15 mai ?\"",
      sender: 'bot',
      timestamp: new Date(),
    },
  ]);
  const [isLoading, setIsLoading] = useState(false);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    if (scrollAreaRef.current) {
      const scrollContainer = scrollAreaRef.current.querySelector('[data-radix-scroll-area-viewport]');
      if (scrollContainer) {
        scrollContainer.scrollTop = scrollContainer.scrollHeight;
      }
    }
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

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
        };
        
        setMessages(prev => [...prev, botMessage]);
      } else {
        // Handle error response
        const errorMessage: Message = {
          id: (Date.now() + 1).toString(),
          content: response.error || "Désolé, je n'ai pas pu traiter votre demande. Veuillez réessayer.",
          sender: 'bot',
          timestamp: new Date(),
        };
        
        setMessages(prev => [...prev, errorMessage]);
      }
    } catch (error) {
      console.error('Error details:', error);
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        content: error instanceof Error ? error.message : "Une erreur s'est produite. Veuillez réessayer plus tard.",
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
        className="fixed bottom-6 right-6 z-50 h-14 w-14 rounded-2xl bg-(--md-prediction) p-0 text-(--md-on-prediction) shadow-lg hover:bg-(--md-prediction)"
        aria-label={isOpen ? t("shell.assistantClose") : t("shell.assistantOpen")}
        aria-expanded={isOpen}
        aria-controls="chat-panel"
      >
        {isOpen ? <X className="h-6 w-6" /> : <MessageCircle className="h-6 w-6" />}
      </Button>

      {/* Chatbot window */}
      {isOpen && (
        <div id="chat-panel" ref={panelRef} role="region" aria-label="Assistant de stock" tabIndex={-1} onKeyDown={event => { if (event.key === "Escape") { event.stopPropagation(); close(); } }} className="fixed bottom-24 right-4 z-50 flex h-[600px] max-h-[calc(100dvh-8rem)] w-[min(500px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border bg-card shadow-2xl outline-none sm:right-6">
          <ChatHeader onClose={close} />
          
          <ScrollArea ref={scrollAreaRef} className="flex-1 p-4">
            <div className="space-y-4">
              {messages.map((message) => (
                <ChatMessage key={message.id} message={message} />
              ))}
              {isLoading && (
                <div className="flex gap-3 mb-4">
                  <div className="w-8 h-8 bg-chat-primary rounded-full flex items-center justify-center">
                    <span className="text-white bg-purple-400 rounded-full px-2 py-2 text-xs font-semibold">AI</span>
                  </div>
                  <div className="bg-chat-bubble-bot text-white rounded-2xl rounded-bl-md px-4 py-3">
                    <div className="flex gap-1">
                      <div className="w-2 h-2 bg-white rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                      <div className="w-2 h-2 bg-white rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                      <div className="w-2 h-2 bg-white rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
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