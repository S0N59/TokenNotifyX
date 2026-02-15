export {};

declare global {
    interface Window {
        Telegram?: {
            WebApp?: {
                initData?: string;
                themeParams: Record<string, string | undefined>;
                ready: () => void;
                expand: () => void;
            };
        };
    }
}

