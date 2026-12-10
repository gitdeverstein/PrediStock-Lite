import api from '@/lib/api-client';
import i18next from 'i18next';

export interface ChatResponse {
  success: boolean;
  data: string;
  message?: string;
  error?: string;
}

export const sendChatMessage = async (message: string, history: { role: 'user' | 'assistant'; content: string }[] = []): Promise<ChatResponse> => {
  try {
    const response = await api.post('/forecasting/chat/', { message, history: history.slice(-10) });
    const raw = response.data;

    // L'endpoint retourne { success, data, message }
    // data peut contenir { recommendation, user_friendly_response }
    const payload = raw?.data ?? raw;

    let displayContent = "";
    if (payload?.user_friendly_response) {
      displayContent = String(payload.user_friendly_response) + (payload.source ? `\n\n${i18next.t('chat.source', { source: payload.source, date: new Date(payload.as_of).toLocaleString(i18next.resolvedLanguage === 'en' ? 'en-US' : 'fr-FR') })}` : '');
    } else if (typeof payload === 'object' && payload !== null) {
      displayContent = JSON.stringify(payload, null, 2);
    } else {
      displayContent = String(payload ?? "");
    }

    return {
      success: true,
      data: displayContent,
      message: raw?.message,
    };
  } catch (error: unknown) {
    const axiosError = error as { response?: { data?: { message?: string; error?: string } }; message?: string };
    const msg =
      axiosError?.response?.data?.message ||
      axiosError?.response?.data?.error ||
      axiosError?.message ||
      i18next.t('errors.chatFailed');
    return { success: false, error: msg, data: "" };
  }
};