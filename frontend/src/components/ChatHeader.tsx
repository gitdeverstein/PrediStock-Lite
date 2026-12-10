import { TrendingUp, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface ChatHeaderProps {
  onClose?: () => void;
}

const ChatHeader = ({ onClose }: ChatHeaderProps) => {
  return (
    <div className="bg-sidebar-accent text-sidebar-accent-foreground font-medium px-6 py-4 rounded-t-2xl">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="bg-white/20 p-2 rounded-lg">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-semibold text-lg">StockTalk AI</h2>
            <p className="text-sm text-white/100">Votre assistant de prévision des stocks</p>
          </div>
        </div>
        
        <div className="flex items-center gap-2">
          {onClose && (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Fermer l’assistant"
              onClick={onClose}
              className="h-8 w-8 p-0 text-white rounded-full"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
};

export default ChatHeader;