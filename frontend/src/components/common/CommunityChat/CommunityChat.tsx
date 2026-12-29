import community from '../../../../../app/config/community.json';
import {stockListFits, type StockListShare} from '../../StockAnalysis/stockListSharing';
import type {StockNewsArticle} from '../../../services/stockNews';
import ModalOverlay from '../ModalOverlay/ModalOverlay';
import ModalCloseButton from '../ModalOverlay/ModalCloseButton';
import {Play} from 'lucide-react';
import {getTopmostModalOverlay} from '../ModalOverlay/modalStack';
import ImageViewer from '../../ImageViewer/ImageViewer';
import {useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode} from 'react';
import {useTranslation} from 'react-i18next';
import {SUPPORTED_LANGUAGES} from '../../../i18n/languages';
import './CommunityChat.css';
import {useCommunityMaintenance} from './useCommunityMaintenance';
import {createRoomStockNameResolver} from './resolveRoomStockNames';
import CommunityAnnouncementEditor, {readAnnouncementEditorRequest, type AnnouncementEditorRequest} from './CommunityAnnouncementEditor';
import CommunityAvatarMenu from './CommunityAvatarMenu';
import {readStockChatScope, saveStockChatScope, STOCK_SYMBOL, type StockChatScope} from './stockChatScope';
import {STOCK_ANALYSIS_SHORTCUT_KEY, STOCK_MARKETS} from '../../../services/stockAnalysis';

const FRAME_READY_TIMEOUT_MS = 15_000;
const YOUTUBE_VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const SHORTCUT_MESSAGE = 'vyact:community-shortcut';
const MAX_CHART_PREVIEW_IMAGES = 3;
const MAX_CHART_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_COMMUNITY_MESSAGE_LENGTH = 2000;
const TRANSLATION_TIMEOUT_MS = 310_000;
const TRANSLATION_LANGUAGES = new Set(SUPPORTED_LANGUAGES.map(({value}) => value));
const SHIFT_SHORTCUT_KEYS = [STOCK_ANALYSIS_SHORTCUT_KEY, 'A', 'B', 'D', 'G', 'J', 'L', 'M', 'N', 'S'];
const COMMUNITY_SHORTCUTS = new Map([
    ...SHIFT_SHORTCUT_KEYS.map(key => [`Shift+Key${key}`, key] as const),
    ['Digit1', '1'],
    ['KeyK', 'k'],
    ['Slash', '/'],
    ['Shift+Comma', '<'],
]);

const STOCK_COMMUNITY_SHORTCUTS = new Map([
    ...COMMUNITY_SHORTCUTS,
    ...Array.from({length: 5}, (_, index) => [`Digit${index + 2}`, String(index + 2)] as const),
    ['Shift+KeyH', 'H'],
    ['Shift+KeyI', 'I'],
    ['ArrowLeft', 'ArrowLeft'],
]);

export type MarketSummaryAttachmentAction = {capture: (target?: string) => void; disabled: boolean; capturing: boolean; supportsTarget: boolean; attachNews?: {disabled: boolean; attachedUrls: ReadonlySet<string>; add: (article: StockNewsArticle) => void}};

export type CommunityChatEntry = 'main' | 'stock-analysis' | 'novel-studio';

const THEME_TOKENS = ['--bg', '--bg-secondary', '--surface', '--surface2', '--border', '--accent', '--info', '--text', '--muted', '--on-accent', '--warn', '--overlay', '--success', '--action-delete'];
function resolveAvatar(path: unknown, origin: string) {
    if (typeof path !== 'string') return;
    if (/^\/(assets|avatars|src)\/[a-zA-Z0-9_/.-]+$/.test(path)) return new URL(path, origin).href;
    if (!path.startsWith(`${community.mediaOrigin}/`)) return;
    const pathname = new URL(path).pathname;
    if (/^\/(local|prod)\/profile\/\d+\/[a-f0-9-]+\.jpg$/.test(pathname)
        || /^\/presets\/v1\/preset-[1-6]\.webp$/.test(pathname)) return path;
}
const configuredUrl = import.meta.env.VITE_COMMUNITY_URL?.trim();
const COMMUNITY_URL = configuredUrl || (import.meta.env.DEV ? community.devOrigin : community.webOrigin);

function sendStockScope(frame: HTMLIFrameElement | null, scope: StockChatScope, origin: string) {
    frame?.contentWindow?.postMessage({type: 'vyact:community-select-scope', marketName: '', ...scope}, origin);
}

function isChartImage(image: unknown): image is Blob {
    return image instanceof Blob && image.type === 'image/png' && image.size > 0 && image.size <= MAX_CHART_IMAGE_BYTES;
}

export type StockListShares = Record<'favorites' | 'groups', StockListShare | null>;

function stockListAvailability(snapshot: StockListShare | null) {
    if (!snapshot || (!snapshot.favorites.length && !snapshot.groups.length)) return 'unavailable';
    return stockListFits(snapshot) ? 'ready' : 'tooLarge';
}

type ChartAttachmentKind = 'chart' | 'sector-map';

function sendChartAvailability(frame: HTMLIFrameElement | null, origin: string, available: boolean, kind: ChartAttachmentKind, shares?: StockListShares) {
    const stockListOptions = shares && {
        market: (shares.favorites ?? shares.groups)?.market,
        favorites: stockListAvailability(shares.favorites),
        groups: stockListAvailability(shares.groups),
    };
    frame?.contentWindow?.postMessage({type: 'vyact:community-chart-availability', available, kind, stockListOptions}, origin);
}

const TRANSLATION_PREFERENCES_TIMEOUT_MS = 15_000;
const TRANSLATION_PREFERENCES_URL = '/api/community/translation-preferences';
const TRANSLATION_PREFERENCES_UPDATED = 'vyact:community-translation-preferences-updated';
let translationPreferenceWrites: Promise<unknown> = Promise.resolve();

function CommunityChatFrame({onConnectionLost, visible, entry = 'main', title, unavailableMessage, loadingIndicator, stockPicker, captureChart, chartAttachmentKind = 'chart', captureMarketSummary, onMarketSummaryAttachmentChange, onOpenStockList, stockListShares}: {
    onConnectionLost: () => void;
    visible: boolean;
    entry?: CommunityChatEntry;
    title: string;
    unavailableMessage: string;
    loadingIndicator?: ReactNode;
    chartAttachmentKind?: ChartAttachmentKind;
    captureChart?: () => Promise<Blob | null>;
    stockListShares?: StockListShares;
    onOpenStockList?: (snapshot: unknown) => void;
    captureMarketSummary?: (target?: string) => Promise<Blob | null>;
    onMarketSummaryAttachmentChange?: (attach: MarketSummaryAttachmentAction | null) => void;
    stockPicker?: (enabled: boolean, scope: StockChatScope, selectScope: (scope: StockChatScope) => void, accountMenu: ReactNode) => ReactNode;
}) {
    const {i18n, t} = useTranslation('main');
    const playYouTubeLabel = t('stockAnalysis.community.playYouTubeVideo');
    const shortcuts = entry === 'stock-analysis' ? STOCK_COMMUNITY_SHORTCUTS : COMMUNITY_SHORTCUTS;
    const language = i18n.resolvedLanguage ?? i18n.language;
    const [initialLanguage] = useState(language);
    const [frameReady, setFrameReady] = useState(false);
    const [frameTimedOut, setFrameTimedOut] = useState(false);
    const [picker, setPicker] = useState({visible: false, enabled: false});
    const [account, setAccount] = useState<{nickname: string; nicknameEditLabel?: string; avatarSrc?: string; avatarEditLabel?: string; adminLabel?: string; logoutLabel: string; withdrawLabel?: string} | null>(null);
    const [announcementEditor, setAnnouncementEditor] = useState<AnnouncementEditorRequest | null>(null);
    const closeAnnouncementEditor = useCallback(() => setAnnouncementEditor(null), []);
    const iframe = useRef<HTMLIFrameElement>(null);
    const stage = useRef<HTMLDivElement>(null);
    const [broadcastExpanded, setBroadcastExpanded] = useState(false);
    const broadcastBounds = useRef<DOMRect | undefined>(undefined);
    useEffect(() => {
        if (!visible) setBroadcastExpanded(false);
    }, [visible]);
    useLayoutEffect(() => {
        const frame = iframe.current;
        const container = stage.current;
        if (!broadcastExpanded || !frame || !container) return;
        const origin = new URL(COMMUNITY_URL).origin;
        const titlebar = document.querySelector<HTMLElement>('.titlebar');
        const update = () => {
            const stageBounds = container.getBoundingClientRect();
            const overlayTop = Math.max(0, Math.min(titlebar?.getBoundingClientRect().bottom ?? 0, stageBounds.top));
            const bounds = new DOMRect(stageBounds.left, stageBounds.top - overlayTop, stageBounds.width, stageBounds.height);
            if (bounds.left < 240 || bounds.height < 140) {
                setBroadcastExpanded(false);
                return;
            }
            broadcastBounds.current = bounds;
            frame.style.setProperty('--community-broadcast-top', `${overlayTop}px`);
            frame.style.setProperty('--community-broadcast-right', `${bounds.right}px`);
            frame.style.setProperty('--community-broadcast-height', `${bounds.bottom}px`);
            frame.contentWindow?.postMessage({type: 'vyact:community-broadcast-layout', chatWidth: bounds.width, chatTop: bounds.top}, origin);
        };
        update();
        const observer = new ResizeObserver(update);
        observer.observe(container);
        if (titlebar) observer.observe(titlebar);
        window.addEventListener('resize', update);
        window.addEventListener('scroll', update, true);
        return () => {
            observer.disconnect();
            window.removeEventListener('resize', update);
            window.removeEventListener('scroll', update, true);
            frame.contentWindow?.postMessage({type: 'vyact:community-broadcast-layout', chatWidth: 0}, origin);
            frame.style.removeProperty('--community-broadcast-clip');
            broadcastBounds.current = undefined;
        };
    }, [broadcastExpanded]);
    const [marketSummaryStatus, setMarketSummaryStatus] = useState<{full: boolean; capturing: boolean; sending: boolean; supportsTarget: boolean; supportsNews: boolean; newsFull: boolean; attachedNewsUrls: ReadonlySet<string>}>();
    const marketSummaryCapture = useRef(captureMarketSummary);
    useEffect(() => {marketSummaryCapture.current = captureMarketSummary;}, [captureMarketSummary]);
    useEffect(() => {
        if (!onMarketSummaryAttachmentChange || !marketSummaryStatus) return;
        const origin = new URL(COMMUNITY_URL).origin;
        onMarketSummaryAttachmentChange({
            disabled: marketSummaryStatus.full || marketSummaryStatus.capturing || marketSummaryStatus.sending,
            capturing: marketSummaryStatus.capturing,
            supportsTarget: marketSummaryStatus.supportsTarget,
            attachNews: marketSummaryStatus.supportsNews ? {
                disabled: marketSummaryStatus.sending || marketSummaryStatus.newsFull,
                attachedUrls: marketSummaryStatus.attachedNewsUrls,
                add: article => {
                    if (marketSummaryStatus.sending || marketSummaryStatus.newsFull) return;
                    iframe.current?.contentWindow?.postMessage({type: 'vyact:community-news-attach', article}, origin);
                },
            } : undefined,
            capture: target => iframe.current?.contentWindow?.postMessage({type: 'vyact:community-market-summary-capture', target}, origin),
        });
        return () => onMarketSummaryAttachmentChange(null);
    }, [marketSummaryStatus, onMarketSummaryAttachmentChange]);
    const [youtubeVideoId, setYouTubeVideoId] = useState<string>();
    const closeYouTubeVideo = useCallback(() => {
        setYouTubeVideoId(undefined);
        if (!iframe.current?.closest('[hidden], [inert]')) iframe.current?.focus({preventScroll: true});
    }, []);
    const [chartImages, setChartImages] = useState<Blob[]>();
    const [chartImageIndex, setChartImageIndex] = useState(0);
    const [chartImageSources, setChartImageSources] = useState<{images: Blob[]; items: {src: string; alt: string}[]}>();
    useEffect(() => {
        if (!chartImages) return;
        const items = chartImages.map((image, index) => ({src: URL.createObjectURL(image), alt: `chart-${index + 1}.png`}));
        setChartImageSources({images: chartImages, items});
        return () => items.forEach(({src}) => URL.revokeObjectURL(src));
    }, [chartImages]);
    const closeChartImage = useCallback(() => {
        setChartImages(undefined);
        setChartImageSources(undefined);
        if (!iframe.current?.closest('[hidden], [inert]')) iframe.current?.focus();
    }, []);
    const chartCapture = useRef({capture: captureChart, kind: chartAttachmentKind, stockListShares});
    useEffect(() => {
        chartCapture.current = {capture: captureChart, kind: chartAttachmentKind, stockListShares};
        if (entry === 'stock-analysis' && COMMUNITY_URL) {
            sendChartAvailability(iframe.current, new URL(COMMUNITY_URL).origin, !!captureChart, chartAttachmentKind, stockListShares);
        }
    }, [captureChart, chartAttachmentKind, entry, stockListShares]);
    const [stockScope, setStockScope] = useState(readStockChatScope);
    const stockScopeRef = useRef(stockScope);
    const restoredStockScope = useRef(false);
    const checkStockScope = useRef(false);
    useEffect(() => {
        if (!visible || entry !== 'stock-analysis' || !COMMUNITY_URL) return;
        checkStockScope.current = true;
        iframe.current?.contentWindow?.postMessage(
            {type: 'vyact:community-stock-picker-request'}, new URL(COMMUNITY_URL).origin,
        );
    }, [entry, visible]);

    const [initialTheme] = useState(() => document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
    const hasLoadingIndicator = loadingIndicator != null;
    useEffect(() => {
        if (frameReady || !hasLoadingIndicator) return;
        const timeout = window.setTimeout(() => setFrameTimedOut(true), FRAME_READY_TIMEOUT_MS);
        return () => window.clearTimeout(timeout);
    }, [frameReady, hasLoadingIndicator]);
    useEffect(() => {
        if (!COMMUNITY_URL) return;
        const origin = new URL(COMMUNITY_URL).origin;
        const translationSession = new AbortController();
        const resolveRoomStockNames = createRoomStockNameResolver(language, translationSession.signal,
            key => i18n.t(`stockAnalysis.${key}`, {ns: 'main', lng: language}));
        let translating = false;
        const translateMessage = async (frame: HTMLIFrameElement, requestId: string, input: {text: string} | {fields: string[]}, targetLanguage: string) => {
            const reply = (result: {translation?: string; error?: 'busy' | 'failed'}) => {
                if (!translationSession.signal.aborted) {
                    frame.contentWindow?.postMessage({type: 'vyact:community-translation-result', requestId, language: targetLanguage, ...result}, origin);
                }
            };
            if (translating) {
                reply({error: 'busy'});
                return;
            }
            translating = true;
            try {
                const target = new Intl.DisplayNames(['en'], {type: 'language'}).of(targetLanguage) ?? targetLanguage;
                const response = await fetch('/api/community/translate', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    signal: AbortSignal.any([translationSession.signal, AbortSignal.timeout(TRANSLATION_TIMEOUT_MS)]),
                    body: JSON.stringify({...input, target_lang: target}),
                });
                if (!response.ok) {
                    reply({error: response.status === 409 ? 'busy' : 'failed'});
                    return;
                }
                const {translated} = await response.json();
                const translation = typeof translated === 'string' ? translated.trim() : '';
                reply(translation ? {translation} : {error: 'failed'});
            } catch {
                reply({error: 'failed'});
            } finally {
                translating = false;
            }
        };
        const sendTheme = () => {
            const root = document.documentElement;
            const styles = getComputedStyle(root);
            iframe.current?.contentWindow?.postMessage({type: 'vyact:community-theme', theme: root.dataset.theme === 'light' ? 'light' : 'dark',
                tokens: Object.fromEntries(THEME_TOKENS.map(token => [token, styles.getPropertyValue(token).trim()])),
                language, shortcuts: [...shortcuts.keys()]}, origin);
        };
        const requestPickerStatus = () => {
            if (entry === 'stock-analysis') {
                iframe.current?.contentWindow?.postMessage({type: 'vyact:community-stock-picker-request'}, origin);
            }
        };
        const syncFrame = () => {
            sendTheme();
            requestPickerStatus();
            if (entry === 'stock-analysis') {
                sendChartAvailability(iframe.current, origin, !!chartCapture.current.capture, chartCapture.current.kind, chartCapture.current.stockListShares);
                iframe.current?.contentWindow?.postMessage({type: 'vyact:community-market-summary-status-request'}, origin);
            }
        };
        const onFrameLoad = () => {
            closeAnnouncementEditor();
            setYouTubeVideoId(undefined);
            setMarketSummaryStatus(undefined);
            restoredStockScope.current = false;
            syncFrame();
            if (entry !== 'stock-analysis') setFrameReady(true);
        };
        let preferencesRead = 0;
        const sendTranslationPreferences = async (frame: HTMLIFrameElement, change?: {direction: string; language: string}) => {
            const reply = (data: object) => {
                if (!translationSession.signal.aborted) frame.contentWindow?.postMessage({
                    type: 'vyact:community-translation-preferences', ...data,
                }, origin);
            };
            const read = change ? undefined : ++preferencesRead;
            try {
                if (change) {
                    const write = translationPreferenceWrites.then(() => fetch(TRANSLATION_PREFERENCES_URL, {
                        method: 'PATCH',
                        signal: AbortSignal.timeout(TRANSLATION_PREFERENCES_TIMEOUT_MS),
                        headers: {'Content-Type': 'application/json'},
                        body: JSON.stringify(change),
                    }));
                    translationPreferenceWrites = write.catch(() => {});
                    const response = await write;
                    if (!response.ok) throw new Error();
                    window.dispatchEvent(new Event(TRANSLATION_PREFERENCES_UPDATED));
                    return;
                }
                const response = await fetch(TRANSLATION_PREFERENCES_URL, {
                    cache: 'no-store',
                    signal: AbortSignal.any([translationSession.signal, AbortSignal.timeout(TRANSLATION_PREFERENCES_TIMEOUT_MS)]),
                });
                if (!response.ok) throw new Error();
                const preferences = await response.json();
                if (read === preferencesRead) reply({preferences});
            } catch {
                if (change || read === preferencesRead) reply({failed: true});
            }
        };
        const refreshTranslationPreferences = () => {
            if (iframe.current) void sendTranslationPreferences(iframe.current);
        };
        window.addEventListener(TRANSLATION_PREFERENCES_UPDATED, refreshTranslationPreferences);
        const onMessage = (event: MessageEvent) => {
            const frame = iframe.current;
            if (!frame || event.origin !== origin || event.source !== frame.contentWindow) return;
            if (event.data?.type === 'vyact:community-broadcast-expand') {
                const canExpand = (stage.current?.getBoundingClientRect().left ?? 0) >= 240 &&
                    !frame.closest('[hidden], [inert]');
                if (canExpand) setBroadcastExpanded(true);
                else frame.contentWindow?.postMessage({type: 'vyact:community-broadcast-layout', chatWidth: 0, localFallback: true}, origin);
                return;
            }
            if (event.data?.type === 'vyact:community-broadcast-collapse') {
                setBroadcastExpanded(false);
                return;
            }
            if (event.data?.type === 'vyact:community-broadcast-player-bounds') {
                const bounds = broadcastBounds.current;
                const {left, right, top, bottom} = event.data;
                if (bounds && [left, right, top, bottom].every(Number.isFinite)) {
                    const edge = bounds.left;
                    const playerLeft = Math.max(0, Math.min(left, edge));
                    const playerRight = Math.max(playerLeft, Math.min(right, edge));
                    const playerTop = Math.max(0, Math.min(top, bounds.bottom));
                    const playerBottom = Math.max(playerTop, Math.min(bottom, bounds.bottom));
                    frame.style.setProperty('--community-broadcast-clip',
                        `path("M ${edge} ${bounds.top} H ${bounds.right} V ${bounds.bottom} H ${edge} Z M ${playerLeft} ${playerTop} H ${playerRight} V ${playerBottom} H ${playerLeft} Z")`);
                }
                return;
            }
            if (event.data?.type === 'vyact:community-open-screen-audio-settings') {
                if (frame.getClientRects().length && !frame.closest('[hidden], [inert]')) {
                    void window.ragAPI?.openScreenAudioSettings?.().catch(console.error);
                }
                return;
            }
            if (event.data?.type === 'vyact:community-connection-lost') {
                checkStockScope.current = true;
                onConnectionLost();
                return;
            }
            if (event.data?.type === 'vyact:community-announcement-editor') {
                const [port] = event.ports;
                if (!port) return;
                const request = readAnnouncementEditorRequest(event.data, port);
                if (entry === 'stock-analysis' && request
                    && frame.getClientRects().length && !frame.closest('[hidden], [inert]')) {
                    setAnnouncementEditor(request);
                } else {
                    port.postMessage({type: 'cancel'});
                    port.close();
                }
                return;
            }
            if (event.data?.type === 'vyact:community-youtube-open') {
                const {videoId} = event.data;
                if (typeof videoId === 'string' && YOUTUBE_VIDEO_ID.test(videoId)
                    && frame.getClientRects().length && !frame.closest('[hidden], [inert]')) {
                    setYouTubeVideoId(videoId);
                }
                return;
            }
            if (entry === 'stock-analysis' && event.data?.type === 'vyact:community-chart-open') {
                if (frame.closest('[hidden], [inert]')) return;
                const {image, images, index} = event.data;
                if (Array.isArray(images) && images.length > 0 && images.length <= MAX_CHART_PREVIEW_IMAGES
                    && images.every(isChartImage) && Number.isInteger(index) && index >= 0 && index < images.length) {
                    frame.blur();
                    setChartImages(images);
                    setChartImageIndex(index);
                } else if (isChartImage(image)) {
                    frame.blur();
                    setChartImages([image]);
                    setChartImageIndex(0);
                }
                return;
            }
            if (entry === 'stock-analysis' && event.data?.type === 'vyact:community-stock-list-request') {
                const {kind, requestId, market}: {kind: unknown; requestId: unknown; market: unknown} = event.data;
                if (frame.closest('[hidden], [inert]') || (kind !== 'favorites' && kind !== 'groups') ||
                    typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(requestId)) return;
                const snapshot = chartCapture.current.stockListShares?.[kind] ?? null;
                frame.contentWindow?.postMessage({
                    type: 'vyact:community-stock-list-attach', requestId,
                    snapshot: snapshot?.market === market && stockListAvailability(snapshot) === 'ready' ? snapshot : null,
                }, origin);
                return;
            }
            if (entry === 'stock-analysis' && event.data?.type === 'vyact:community-stock-list-open') {
                if (!frame.closest('[hidden], [inert]')) onOpenStockList?.(event.data.snapshot);
                return;
            }
            if (entry === 'stock-analysis' && event.data?.type === 'vyact:community-market-summary-status') {
                setMarketSummaryStatus(event.data.ready === true ? {
                    full: event.data.full === true,
                    capturing: event.data.capturing === true,
                    sending: event.data.sending === true,
                    supportsTarget: event.data.supportsTarget === true,
                    supportsNews: event.data.supportsNews === true,
                    newsFull: event.data.newsFull === true,
                    attachedNewsUrls: new Set<string>(Array.isArray(event.data.attachedNewsUrls)
                        ? event.data.attachedNewsUrls.slice(0, 3).filter((url: unknown): url is string => typeof url === 'string')
                        : []),
                } : undefined);
                return;
            }
            if (entry === 'stock-analysis' && event.data?.type === 'vyact:community-chart-status') {
                sendChartAvailability(frame, origin, !!chartCapture.current.capture, chartCapture.current.kind, chartCapture.current.stockListShares);
                return;
            }
            if (entry === 'stock-analysis' && event.data?.type === 'vyact:community-chart-request') {
                const {requestId} = event.data;
                if (typeof requestId !== 'string' || !/^[a-f0-9-]{36}$/i.test(requestId)) return;
                const reply = (chart: Blob | null) => frame.contentWindow?.postMessage({
                    type: 'vyact:community-chart-result', requestId, chart,
                }, origin);
                const target = typeof event.data.target === 'string' ? event.data.target : undefined;
                const capture = event.data.kind === 'market-summary' ? marketSummaryCapture.current : chartCapture.current.capture;
                if (capture && !frame.closest('[hidden], [inert]')) void capture(target).then(reply, () => reply(null));
                else reply(null);
                return;
            }
            if (entry === 'stock-analysis' && event.data?.type === 'vyact:community-stock-scope-selected') {
                const {market, symbol, stockName} = event.data;
                const validMarket = STOCK_MARKETS.find(candidate => candidate === market);
                if (!validMarket || (symbol !== undefined && (typeof symbol !== 'string' || !STOCK_SYMBOL.test(symbol)))) return;
                const scope = {market: validMarket, symbol, stockName: symbol && typeof stockName === 'string' ? stockName : undefined};
                stockScopeRef.current = scope;
                setStockScope(scope);
                saveStockChatScope(scope);
                return;
            }
            if (entry === 'stock-analysis' && event.data?.type === 'vyact:community-room-stock-names-request') {
                const {keys} = event.data;
                void resolveRoomStockNames(keys).then(names => {
                    if (!translationSession.signal.aborted) frame.contentWindow?.postMessage({
                        type: 'vyact:community-room-stock-names', names, language,
                    }, origin);
                });
                return;
            }
            if (event.data?.type === 'vyact:community-translation-preferences-request') {
                void sendTranslationPreferences(frame);
                return;
            }
            if (event.data?.type === 'vyact:community-translation-preference-change') {
                const {direction, language: target} = event.data;
                if ((direction === 'incoming' || direction === 'outgoing')
                    && typeof target === 'string' && (target === '' || TRANSLATION_LANGUAGES.has(target))) {
                    void sendTranslationPreferences(frame, {direction, language: target});
                }
                return;
            }
            if (event.data?.type === 'vyact:community-translate-message') {
                const {requestId, text, fields, targetLanguage} = event.data;
                const validFields = Array.isArray(fields) && fields.length > 0 && fields.length <= 7 &&
                    fields.every(field => typeof field === 'string' && field.trim() && field.length <= MAX_COMMUNITY_MESSAGE_LENGTH) &&
                    fields.reduce((length, field) => length + field.length, 0) <= 6500;
                const input = validFields ? {fields}
                    : typeof text === 'string' && text.length <= MAX_COMMUNITY_MESSAGE_LENGTH && text.trim() ? {text} : undefined;
                if (typeof requestId === 'string' && /^[\da-f-]{36}$/i.test(requestId)
                    && input) {
                    const target = targetLanguage ?? language;
                    if (typeof target === 'string' && TRANSLATION_LANGUAGES.has(target)) {
                        void translateMessage(frame, requestId, input, target);
                    }
                }
                return;
            }
            if (event.data?.type === 'vyact:community-ready') {
                syncFrame();
                void sendTranslationPreferences(frame);
                return;
            }
            if (event.data?.type === 'vyact:community-pointerdown') {
                frame.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}));
                return;
            }
            if (entry === 'stock-analysis' && event.data?.type === 'vyact:community-stock-picker') {
                if (event.data.ready !== false) setFrameReady(true);
                setPicker({visible: event.data.visible === true, enabled: event.data.enabled === true});
                const {nickname, nicknameEditLabel, avatarPath, avatarEditLabel, adminLabel, logoutLabel, withdrawLabel} = event.data;
                if (typeof nickname !== 'string') restoredStockScope.current = false;
                if (event.data.enabled === true && (!restoredStockScope.current || checkStockScope.current)) {
                    const shouldRestore = event.data.hasStockScope === false
                        || (event.data.hasStockScope === undefined && !restoredStockScope.current);
                    checkStockScope.current = false;
                    restoredStockScope.current = true;
                    if (shouldRestore && stockScopeRef.current.market) sendStockScope(frame, stockScopeRef.current, origin);
                }
                setAccount(typeof nickname === 'string' && typeof logoutLabel === 'string' ? {
                    nickname, logoutLabel,
                    withdrawLabel: typeof withdrawLabel === 'string' ? withdrawLabel : undefined,
                    nicknameEditLabel: typeof nicknameEditLabel === 'string' ? nicknameEditLabel : undefined,
                    avatarSrc: resolveAvatar(avatarPath, origin),
                    avatarEditLabel: typeof avatarEditLabel === 'string' ? avatarEditLabel : undefined,
                    adminLabel: typeof adminLabel === 'string' ? adminLabel : undefined,
                } : null);
                return;
            }
            if (event.data?.type === 'vyact:community-shortcut-dismiss') {
                if (document.activeElement === frame && !frame.closest('[hidden], [inert]')
                    && getTopmostModalOverlay()?.classList.contains('shortcut-modal-overlay')) {
                    window.dispatchEvent(new KeyboardEvent('keydown', {key: 'Escape', cancelable: true}));
                }
                return;
            }
            if (event.data?.type !== SHORTCUT_MESSAGE || document.activeElement !== frame
                || frame.closest('[hidden], [inert]')) return;
            const {code, shiftKey, metaKey, ctrlKey} = event.data;
            if (typeof code !== 'string' || typeof shiftKey !== 'boolean'
                || typeof metaKey !== 'boolean' || typeof ctrlKey !== 'boolean' || metaKey === ctrlKey) return;
            const key = shortcuts.get(shiftKey ? `Shift+${code}` : code);
            if (!key) return;
            frame.dispatchEvent(new KeyboardEvent('keydown', {
                key, code, shiftKey, metaKey, ctrlKey, bubbles: true, cancelable: true,
            }));
        };
        const frame = iframe.current;
        frame?.addEventListener('load', onFrameLoad);
        window.addEventListener('message', onMessage);
        const observer = new MutationObserver(sendTheme);
        observer.observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme', 'style', 'class']});
        syncFrame();
        return () => {window.removeEventListener(TRANSLATION_PREFERENCES_UPDATED, refreshTranslationPreferences); translationSession.abort(); observer.disconnect(); frame?.removeEventListener('load', onFrameLoad); window.removeEventListener('message', onMessage);};
    }, [entry, i18n, language, shortcuts, onOpenStockList, closeAnnouncementEditor, onConnectionLost]);
    if (!COMMUNITY_URL) return <p className="community-chat-unavailable">{unavailableMessage}</p>;
    const url = new URL(COMMUNITY_URL);
    url.searchParams.set('embed', 'true');
    url.searchParams.set('hostBroadcastOverlay', 'true');
    if (window.ragAPI?.platform === 'darwin' && window.ragAPI.openScreenAudioSettings) {
        url.searchParams.set('hostScreenAudioSettings', 'true');
    }
    url.searchParams.set('hostYouTube', 'true');
    if (entry === 'stock-analysis') {
        url.searchParams.set('hostAnnouncementEditor', 'true');
        url.searchParams.set('hostAnnouncementDetails', 'true');
    }
    if (window.ragAPI || import.meta.env.DEV) url.searchParams.set('hostLinkPreviews', 'true');
    url.searchParams.set('entry', entry);
    url.searchParams.set('theme', initialTheme);
    if (initialLanguage) url.searchParams.set('lang', initialLanguage);
    const selectScope = (scope: StockChatScope) => {
        const previous = stockScopeRef.current;
        const sameSelection = previous.market === scope.market && previous.symbol === scope.symbol;
        if (sameSelection && previous.stockName === scope.stockName) return;
        stockScopeRef.current = scope;
        setStockScope(scope);
        saveStockChatScope(scope);
        if (sameSelection) {
            iframe.current?.contentWindow?.postMessage({type: 'vyact:community-stock-label', ...scope}, url.origin);
        } else {
            sendStockScope(iframe.current, scope, url.origin);
        }
    };
    const accountMenu = account && <CommunityAvatarMenu key={account.nickname} {...account}
        onEditNickname={() => {
            iframe.current?.focus();
            iframe.current?.contentWindow?.postMessage({type: 'vyact:community-edit-nickname'}, url.origin);
        }}
        onEditAvatar={() => {
            iframe.current?.focus();
            iframe.current?.contentWindow?.postMessage({type: 'vyact:community-edit-avatar'}, url.origin);
        }}
        onOpenAdmin={() => iframe.current?.contentWindow?.postMessage({type: 'vyact:community-open-admin'}, url.origin)}
        onWithdraw={() => iframe.current?.contentWindow?.postMessage({type: 'vyact:community-withdraw'}, url.origin)}
        onLogout={() => iframe.current?.contentWindow?.postMessage({type: 'vyact:community-logout'}, url.origin)}/>;
    const waitingForFrame = hasLoadingIndicator && !frameReady;
    return <>
        {announcementEditor && <CommunityAnnouncementEditor request={announcementEditor} onClose={closeAnnouncementEditor}/>}
        {youtubeVideoId && <ModalOverlay onClose={closeYouTubeVideo} captureEscape
            aria-label={playYouTubeLabel}>
            <div className="community-youtube-modal">
                <header>
                    <span className="community-youtube-icon" aria-hidden="true">
                        <Play size={12} fill="currentColor" strokeWidth={0}/>
                    </span>
                    <ModalCloseButton autoFocus onClick={closeYouTubeVideo}/>
                </header>
                <iframe className="community-youtube-player"
                    src={`https://www.youtube-nocookie.com/embed/${youtubeVideoId}?autoplay=1&playsinline=1`}
                    title={playYouTubeLabel} referrerPolicy="strict-origin-when-cross-origin"
                    allow="autoplay; fullscreen; encrypted-media; picture-in-picture; clipboard-write" allowFullScreen/>
            </div>
        </ModalOverlay>}
        {chartImageSources && chartImageSources.images === chartImages && <ImageViewer images={chartImageSources.items}
            currentIndex={chartImageIndex} onClose={closeChartImage} onIndexChange={setChartImageIndex}/>}
        {entry === 'stock-analysis' && (picker.visible || account) &&
            <div hidden={!picker.visible}>{stockPicker?.(picker.enabled, stockScope, selectScope, accountMenu)}</div>}
        <div className="community-chat-stage" ref={stage}>
            <iframe ref={iframe} className="community-chat-frame" src={url.href} aria-label={title}
                data-broadcast-expanded={broadcastExpanded || undefined}
                aria-hidden={waitingForFrame || undefined} data-loading={waitingForFrame || undefined}
                data-tooltip-disabled referrerPolicy="origin" allow="autoplay; fullscreen; clipboard-write; camera; microphone; display-capture"/>
            {waitingForFrame && (frameTimedOut
                ? <div className="community-chat-load-error" role="status">{unavailableMessage}</div>
                : loadingIndicator)}
        </div>
    </>;
}

export default function CommunityChat({visible = true, ...props}: Omit<ComponentProps<typeof CommunityChatFrame>, 'onConnectionLost'> & {
    visible?: boolean;
}) {
    const {maintenance, check} = useCommunityMaintenance(visible);
    if (maintenance) {
        return <div className="community-chat-stage">
            <iframe className="community-chat-frame" srcDoc={maintenance} title={props.title} sandbox=""
                referrerPolicy="no-referrer"/>
        </div>;
    }

    return <CommunityChatFrame {...props} visible={visible} onConnectionLost={check}/>;
}
