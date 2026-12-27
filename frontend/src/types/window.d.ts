interface AppUpdateState {
    status: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'installing' | 'error';
    currentVersion: string;
    updateMode: 'automatic' | 'manual';
    available?: boolean;
    latestVersion?: string;
    releaseUrl?: string;
    progress?: number;
    error?: string;
}

interface Window {
    ragAPI?: {
        platform?: string;
        copyChartImage?: (bytes: Uint8Array) => Promise<boolean>;
        focusWindow?: () => Promise<void>;
        getShutdownNotice?: () => Promise<string[] | null>;
        dismissShutdownNotice?: () => Promise<void>;
        onShutdownBlocked?: (callback: (reasons: string[]) => void) => () => void;
        openScreenAudioSettings?: () => Promise<void>;
        openExternal?: (url: string) => Promise<void>;
        getAppUpdateState?: () => Promise<AppUpdateState>;
        downloadAppUpdate?: () => Promise<AppUpdateState>;
        installAppUpdate?: () => Promise<boolean>;
        onAppUpdateState?: (callback: (state: AppUpdateState) => void) => () => void;
        copyToClipboard?: (text: string) => void;
        minimize?: () => void;
        maximize?: () => void;
        close?: () => void;
        onMaximizeChange?: (callback: (event: unknown, isMaximized: boolean) => void) => void;
        onFullscreenChange?: (callback: (event: unknown, isFullscreen: boolean) => void) => void;
        screenshot?: () => Promise<string | null>;
        setWindowAspectRatio?: (aspectRatio: string) => Promise<boolean>;
        getLoginItem?: () => Promise<boolean>;
        setLoginItem?: (enabled: boolean) => Promise<boolean>;
        selectFolder?: (title?: string, defaultPath?: string) => Promise<string | null>;
        selectFolders?: (title?: string) => Promise<string[]>;
        ai4allLogin?: (labels: {model: string; hint: string; done: string}) => Promise<string | null>;
        browserOpen?: (url?: string) => Promise<BrowserViewState>;
        browserClose?: () => Promise<BrowserViewState>;
        browserNavigate?: (url: string) => Promise<BrowserViewState>;
        browserBack?: () => Promise<BrowserViewState>;
        browserForward?: () => Promise<BrowserViewState>;
        browserReload?: () => Promise<BrowserViewState>;
        browserSetBounds?: (bounds: BrowserViewBounds) => Promise<BrowserViewState>;
        onBrowserState?: (callback: (state: BrowserViewState) => void) => () => void;
        notifyAppReady?: () => void;
    };
}

interface BrowserViewBounds {
    x: number;
    y: number;
    width: number;
    height: number;
    toolbarHeight: number;
    footerHeight?: number;
}

interface BrowserViewState {
    open: boolean;
    url: string;
    title: string;
    loading: boolean;
    canGoBack: boolean;
    canGoForward: boolean;
}
