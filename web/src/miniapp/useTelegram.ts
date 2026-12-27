import { useEffect, useMemo } from 'react';

interface TelegramUser {
  id: number;
  first_name: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
}

interface TelegramWebApp {
  initData: string;
  initDataUnsafe?: {
    user?: TelegramUser;
    start_param?: string;
  };
  colorScheme?: 'light' | 'dark';
  ready: () => void;
  expand: () => void;
  close: () => void;
  enableClosingConfirmation?: () => void;
  disableClosingConfirmation?: () => void;
  openTelegramLink?: (url: string) => void;
  openLink?: (url: string) => void;
  HapticFeedback?: {
    impactOccurred: (style: 'light' | 'medium' | 'heavy' | 'rigid' | 'soft') => void;
    notificationOccurred: (type: 'error' | 'success' | 'warning') => void;
    selectionChanged: () => void;
  };
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: TelegramWebApp;
    };
  }
}

export interface TelegramContextValue {
  webApp: TelegramWebApp | null;
  initData: string;
  user: TelegramUser | null;
  startParam: string | null;
  isInsideTelegram: boolean;
  haptic: {
    tap: () => void;
    success: () => void;
    warn: () => void;
    select: () => void;
  };
  shareInvite: (url: string, text: string) => void;
}

function getInitialCode(): string | null {
  const tg = window.Telegram?.WebApp;
  const startParam = tg?.initDataUnsafe?.start_param;
  if (startParam && startParam.trim()) {
    return startParam.trim().replace(/^join_/i, '').toUpperCase();
  }
  const params = new URLSearchParams(window.location.search);
  const fromQuery = params.get('code') || params.get('tgWebAppStartParam') || params.get('startapp');
  if (fromQuery && fromQuery.trim()) {
    return fromQuery.trim().replace(/^join_/i, '').toUpperCase();
  }
  return null;
}

export function useTelegram(): TelegramContextValue {
  const webApp = window.Telegram?.WebApp ?? null;
  const initData = webApp?.initData ?? '';
  const user = webApp?.initDataUnsafe?.user ?? null;
  const startParam = useMemo(() => getInitialCode(), []);

  useEffect(() => {
    const html = document.documentElement;
    if (webApp && initData) {
      html.dataset.tg = 'true';
      if (webApp.colorScheme) {
        html.dataset.tgScheme = webApp.colorScheme;
      }
      try {
        webApp.ready();
        webApp.expand();
      } catch {
        // Ignore outside real Telegram container
      }
    } else {
      delete html.dataset.tg;
      delete html.dataset.tgScheme;
    }
  }, [webApp, initData]);

  const haptic = useMemo(
    () => ({
      tap: () => {
        try {
          webApp?.HapticFeedback?.impactOccurred('light');
        } catch {
          // noop
        }
      },
      success: () => {
        try {
          webApp?.HapticFeedback?.notificationOccurred('success');
        } catch {
          // noop
        }
      },
      warn: () => {
        try {
          webApp?.HapticFeedback?.notificationOccurred('warning');
        } catch {
          // noop
        }
      },
      select: () => {
        try {
          webApp?.HapticFeedback?.selectionChanged();
        } catch {
          // noop
        }
      },
    }),
    [webApp]
  );

  const shareInvite = (url: string, text: string) => {
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`;
    if (webApp?.openTelegramLink) {
      webApp.openTelegramLink(shareUrl);
    } else {
      window.open(shareUrl, '_blank', 'noopener,noreferrer');
    }
  };

  return {
    webApp,
    initData,
    user,
    startParam,
    isInsideTelegram: Boolean(initData),
    haptic,
    shareInvite,
  };
}
