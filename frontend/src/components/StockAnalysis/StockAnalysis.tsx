import QuickCalculators from '../QuickCalculators/QuickCalculators';
import {journalPriceLoader} from './journalAnalysis';
import {historyClose, lastClosedDay, type JournalClose} from './journalClose';
import TradeJournalOverview from './TradeJournalOverview';
import TradeJournal from './TradeJournal';
import {useTradeJournal} from './useTradeJournal';
import SectorButton from './SectorButton';
import SectorWeightSelect from './SectorWeightSelect';
import StockExchangeBadge from './StockExchangeBadge';
import StockIndexBadges from './StockIndexBadges';
import type {TradePrice} from '../../services/manualTrade';
import IndexForecast from './IndexForecast';
import Backtest from './Backtest';
import SectorRanking from './SectorRanking';
import {SectorRankingIcon, IndexForecastIcon, BacktestIcon, MarketOverviewIcon, InvestorTrendsIcon, StockRankingIcon, QuarterlyTradeIcon, ManualTradeIcon, StockAccountsIcon, TradeJournalIcon} from './stockMenuIcons';
import {StockDetailContext, StockDirectoryContext, type StockDetail} from './StockDetailContext';
import MonthlyTrend, {useMonthlyTrend} from './MonthlyTrend';
import StockAccounts from './StockAccounts';
import {ChartPreferenceContext, useChartPreferenceStore} from './useChartPreferences';
import useVyvowTokenStatus from '../../hooks/useVyvowTokenStatus';
import {VYVOW_TOKEN_CHANGED} from '../../services/vyvow';
import type {TrendResult} from '../../services/investorTrends';
import StockSelectionDiscussion from './StockSelectionDiscussion';
import InvestorTrends from './InvestorTrends';
import {toast} from '../common/ToastNotifications/ToastNotifications';
import type {MarketSummaryAttachmentAction} from '../common/CommunityChat/CommunityChat';
import {stockCurrencies, parseSectorIndex, sectorIndexSymbol, isGlobalIndicator, stockSymbolCode, stockWatchlistKey, supportsStockFinancials} from '../../utils/stockSymbols';
import {captureMarketSummary} from './marketSummarySnapshot';
import {captureFinancialStatement} from './financialStatementSnapshot';
import GlobalMarketIndicators from './GlobalMarketIndicators';
import GlobalMarketRiskBadge from './GlobalMarketRiskBadge';
import useGlobalMarketIndicators from './useGlobalMarketIndicators';
import PinnedIndexBar from './PinnedIndexBar';
import StockSidebarQuote, {StockSidebarIdentity, useSidebarQuotes} from './StockSidebarQuote';
import StockExternalLinks from './StockExternalLinks';
import SectorMembers from './SectorMembers';
import {directorySector, mergeStockListing, matchesStock, withMarketIndices, withSectorMappings} from './stockDirectory';
import useStockAnalysisShortcut from './useStockAnalysisShortcut';
import useStockMarketShortcuts from './useStockMarketShortcuts';
import useStockBackShortcut from './useStockBackShortcut';
import useStockSearchNavigation from './useStockSearchNavigation';
import '../common/WorkspaceLayout/WorkspaceBrand.css';
import useSidebarHover from '../common/WorkspaceLayout/useSidebarHover';
import {WorkspaceSidebarContext} from '../../contexts/WorkspaceSidebarContext';
import StockInstrumentTitle from './StockInstrumentTitle';
import type {ChartSnapshot} from './chartSnapshot';
import {useCallback, useContext, useEffect, useId, useMemo, useRef, useState} from 'react';
import {localizeStockName} from '../../utils/stockDisplayName';
import TradeWorkspace from './TradeWorkspace';
import {ArrowLeft, ChartLine, RefreshCw, Search, X, Settings, Star, Plus, Pencil, Trash2, LayoutGrid, Folders, ChevronDown, Maximize2, Minimize2} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {stockSnapshotCache} from '../../services/stockSnapshotCache';
import {stockAnalysis, STOCK_ANALYSIS_SHORTCUT_KEY, STOCK_MARKETS, type MarketSector, type StockMarket, type StockSymbol} from '../../services/stockAnalysis';
import WorkspaceExitButton from '../common/WorkspaceLayout/WorkspaceExitButton';
import WorkspaceLayout from '../common/WorkspaceLayout/WorkspaceLayout';
import PanelResizer from '../common/PanelResizer/PanelResizer';
import StockMarketSelect from './StockMarketSelect';
import StockFinancialCollection from './StockFinancialCollection';
import StockApiSettings from './StockApiSettings';
import StockLoadingIndicator from './StockLoadingIndicator';
import {getInitialMarket, saveMarketPreference} from './marketPreference';
import StockSectorMap from './StockSectorMap';
import StockPriceChart from './StockPriceChart';
import useChartPages from './useChartPages';
import StockHistory from './StockHistory';
import StockFinancials from './StockFinancials';
import StockNews from './StockNews';
import StockDetailTabs, {type StockDetailTab} from './StockDetailTabs';
import StockListShareDialog from './StockListShareDialog';
import {mergeSharedStockLists, parseStockListShare, type StockListShare} from './stockListSharing';
import StockDiscussionPanel from './StockDiscussionPanel';
import StockDiscussionSidebar from './StockDiscussionSidebar';
import StockGroupDiscussionPanel from './StockGroupDiscussionPanel';
import useStockGroupQuotes from './useStockGroupQuotes';
import useStockGroupDrag from './useStockGroupDrag';
import useStockGroups, {type StockGroup} from './useStockGroups';
import StockGroupDialog from './StockGroupDialog';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import StockRefreshInterval from './StockRefreshInterval';
import {readChartRefreshSeconds, readMapRefreshSeconds, saveChartRefreshSeconds, saveMapRefreshSeconds} from './chartRefreshPreference';
import './StockSearch.css';
import './StockGroups.css';
import useStockWatchlist from './useStockWatchlist';
import '../common/SettingsIconButton/SettingsIconButton.css';
import './StockMarketColors.css';
import './StockAnalysis.css';
import {InstrumentMemoProvider} from './InstrumentMemoProvider';
import StockWatchlistButton from './StockWatchlistButton';

const VISIBLE_SYMBOLS = 100;
const SIDEBAR_WIDTH_KEY = 'vyact:stock-analysis:sidebar-width';
const DEFAULT_SIDEBAR_WIDTH = 248;
const MIN_SIDEBAR_WIDTH = 180;
const MAX_SIDEBAR_WIDTH = DEFAULT_SIDEBAR_WIDTH * 2;
const MIN_CHART_WIDTH = 320;
function readSidebarWidth(): number {
    try {
        const value = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
        if (Number.isFinite(value) && value >= MIN_SIDEBAR_WIDTH && value <= MAX_SIDEBAR_WIDTH) return value;
    } catch { /* Use the default width. */ }
    return DEFAULT_SIDEBAR_WIDTH;
}
const SIDEBAR_COLLAPSED_KEY = 'vyact:stock-analysis:sidebar-collapsed';
function readSidebarCollapsed(): boolean {
    try {return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true';} catch {return false;}
}
export default function StockAnalysis({onClose}: {onClose: () => void}) {
    useStockAnalysisShortcut(STOCK_ANALYSIS_SHORTCUT_KEY, onClose);
    const [apiVersion, setApiVersion] = useState(0);
    const chartPreferences = useChartPreferenceStore();
    return <ChartPreferenceContext.Provider value={chartPreferences}>
        <InstrumentMemoProvider>
            <StockAnalysisContent key={apiVersion} onClose={onClose} onApiSaved={() => {
                setApiVersion(version => version + 1);
            }}/>
        </InstrumentMemoProvider>
    </ChartPreferenceContext.Provider>;
}

function StockAnalysisContent({onClose, onApiSaved}: {onClose: () => void; onApiSaved: () => void}) {
    const {quotes: globalQuotes, failed: globalQuotesFailed} = useGlobalMarketIndicators();
    const {t, i18n} = useTranslation('main');
    const tr = (key: string, options: Record<string, unknown> = {}) => t(`stockAnalysis.${key}`, options);
    const [sidebarWidth, setSidebarWidth] = useState(readSidebarWidth);
    const sidebarLayout = useRef<HTMLElement | null>(null);
    const previewSidebarWidth = useCallback((width: number) => {
        sidebarLayout.current?.style.setProperty('--workspace-sidebar-width', `${width}px`);
    }, []);
    const updateSidebarWidth = (width: number) => {
        setSidebarWidth(width);
        try {localStorage.setItem(SIDEBAR_WIDTH_KEY, String(width));} catch { /* Keep session state. */ }
    };
    const [sidebarCollapsed, setSidebarCollapsed] = useState(readSidebarCollapsed);
    const {visible: sidebarHover, onEnter: onSidebarHoverEnter, onLeave: onSidebarHoverLeave, dismiss: dismissSidebarHover} = useSidebarHover(sidebarCollapsed);
    const toggleSidebar = useCallback(() => {
        dismissSidebarHover();
        const next = !sidebarCollapsed;
        setSidebarCollapsed(next);
        try {localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next));} catch { /* Keep session state. */ }
    }, [sidebarCollapsed, dismissSidebarHover]);
    const registerSidebar = useContext(WorkspaceSidebarContext);
    useEffect(() => {
        registerSidebar({shortcutScope: 'stock-analysis', collapsed: sidebarCollapsed, toggle: toggleSidebar, onHoverEnter: onSidebarHoverEnter, onHoverLeave: onSidebarHoverLeave});
        return () => registerSidebar(null);
    }, [registerSidebar, sidebarCollapsed, toggleSidebar, onSidebarHoverEnter, onSidebarHoverLeave]);
    const [selectedDetailTab, setDetailTab] = useState<StockDetailTab>('chart');
    const [apiSettingsOpen, setApiSettingsOpen] = useState(false);
    const [market, setMarket] = useState<StockMarket>(() => getInitialMarket(i18n.resolvedLanguage ?? i18n.language));
    useEffect(() => {saveMarketPreference(market);}, [market]);
    const [symbols, setSymbols] = useState<StockSymbol[]>(() => stockSnapshotCache.readSymbols(market, i18n.resolvedLanguage) ?? []);
    const [sectorScope, setSectorScope] = useState<{market: StockMarket; sectors: MarketSector[]}>({market, sectors: []});
    const updateMarketSectors = useCallback((sectors: MarketSector[]) => setSectorScope({market, sectors}), [market]);
    const marketSectors = sectorScope.market === market ? sectorScope.sectors : [];
    const [groupSectorScope, setGroupSectorScope] = useState<{market: StockMarket; sectors: MarketSector[]}>({market, sectors: []});
    const updateGroupSectors = useCallback((sectors: MarketSector[]) => setGroupSectorScope({market, sectors}), [market]);
    const groupSectors = groupSectorScope.market === market ? groupSectorScope.sectors : [];
    const [queries, setQueries] = useState({all: '', watchlist: '', journal: ''});
    const searchInput = useRef<HTMLInputElement>(null);
    const marketContent = useRef<HTMLElement>(null);
    const [attachMarketSummary, setAttachMarketSummary] = useState<MarketSummaryAttachmentAction | null>(null);
    const registerMarketSummaryAttachment = useCallback((attach: MarketSummaryAttachmentAction | null) => {
        setAttachMarketSummary(attach);
    }, []);
    const captureSummary = useCallback((target?: string) => {
        const content = marketContent.current;
        if (!content) return Promise.resolve(null);
        if (!target) return captureMarketSummary(content);
        const statement = document.getElementById(target);
        if (!statement?.matches('.stock-financials-statement') || !content.contains(statement)) return Promise.resolve(null);
        return captureFinancialStatement(statement);
    }, []);
    const [captureMap, setCaptureMap] = useState<(() => HTMLCanvasElement | null) | null>(null);
    const registerMapCapture = useCallback((capture: (() => HTMLCanvasElement | null) | null) => {
        setCaptureMap(() => capture);
    }, []);
    const captureChart = useRef<(() => ChartSnapshot) | null>(null);
    const [comparisonTarget, setComparisonTarget] = useState<HTMLDivElement | null>(null);
    const [mapGroupByMarket, setMapGroupByMarket] = useState<Partial<Record<StockMarket, string>>>({});
    const setMapGroupId = useCallback((id: string | undefined) => {
        setMapGroupByMarket(current => current[market] === id ? current : {...current, [market]: id});
    }, [market]);
    const [listView, setListView] = useState<'all' | 'watchlist' | 'groups' | 'journal'>('all');
    const stockGroups = useStockGroups();
    const [selectedGroupId, setSelectedGroupId] = useState<string>('');
    const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
    const [editingGroup, setEditingGroup] = useState<StockGroup | 'new' | null>(null);
    const [deletingGroup, setDeletingGroup] = useState<StockGroup | null>(null);
    const marketGroups = useMemo(() => stockGroups.groups.filter(group => group.market === market), [stockGroups.groups, market]);
    const mapGroupId = marketGroups.find(group => group.id === mapGroupByMarket[market] && group.symbols.length > 0)?.id;
    const selectedGroup = marketGroups.find(group => group.id === selectedGroupId);
    const groupSymbols = new Set(marketGroups.flatMap(group => group.symbols));
    const showEmptyGroups = listView === 'groups' && !groupSymbols.size;
    const dragProps = useStockGroupDrag((source, target) => {
        if (source.symbol && target.symbol) stockGroups.reorderStock(source.groupId, source.symbol, target.symbol);
        else stockGroups.reorder(market, source.groupId, target.groupId);
    });
    const watchlistOnly = listView === 'watchlist';
    const journalOnly = listView === 'journal';
    const searchList = journalOnly ? 'journal' : watchlistOnly ? 'watchlist' : 'all';
    const query = queries[searchList];
    const watchlist = useStockWatchlist();
    const [receivedStockList, setReceivedStockList] = useState<StockListShare | null>(null);
    const openStockList = useCallback((snapshot: unknown) => {
        const share = parseStockListShare(snapshot);
        if (share) setReceivedStockList(share);
    }, []);
    const favoriteShare = useMemo<StockListShare>(() => ({
        market,
        favorites: watchlist.entries.filter(entry => entry.startsWith(`${market}:`)).map(entry => entry.slice(market.length + 1)),
        groups: [],
    }), [market, watchlist.entries]);
    const groupShare = useMemo<StockListShare>(() => ({
        market,
        favorites: [],
        groups: marketGroups.map(({name, symbols}) => ({name, symbols})),
    }), [market, marketGroups]);
    const stockListShares = useMemo(() => ({
        favorites: watchlist.loaded ? favoriteShare : null,
        groups: stockGroups.loaded ? groupShare : null,
    }), [favoriteShare, groupShare, watchlist.loaded, stockGroups.loaded]);

    const [active, setActive] = useState<StockDetail | null>(null);
    const hasVyvowToken = useVyvowTokenStatus();
    const canViewVyvow = market === 'KR' && hasVyvowToken;
    const [stockView, setStockView] = useState<'overview' | 'sectorRank' | 'rank' | 'forecast' | 'backtest' | 'trends' | 'quarterly' | 'manual' | 'accounts'>('overview');
    const [analysisMenu, setAnalysisMenu] = useState<'screen' | 'list'>('list');
    const [backtestStocks, setBacktestStocks] = useState<StockSymbol[]>([]);
    const [journalAnalysisIds, setJournalAnalysisIds] = useState<string[]>([]);
    const [favoriteAnalysisIds, setFavoriteAnalysisIds] = useState<string[]>([]);
    const [analysisIds, setAnalysisIds] = useState<string[]>([]);
    const [forecastStocks, setForecastStocks] = useState<StockSymbol[]>([]);
    const updateForecastStocks = useCallback((stocks: StockSymbol[]) => {
        setForecastStocks(stocks);
        const available = new Set(stocks.map(stock => stock.symbol));
        setAnalysisIds(ids => ids.filter(id => available.has(id)));
    }, []);
    const [tradeStocks, setTradeStocks] = useState<(StockSymbol & TradePrice)[]>([]);
    const [trendResult, setTrendResult] = useState<TrendResult | null>(null);
    const closeVyvow = useCallback(() => {
        setAnalysisMenu('list');
        setStockView('overview');
        setTrendResult(null);
        setAnalysisIds([]);
    }, []);
    useEffect(() => {
        window.addEventListener(VYVOW_TOKEN_CHANGED, closeVyvow);
        return () => {
            window.removeEventListener(VYVOW_TOKEN_CHANGED, closeVyvow);
        };
    }, [closeVyvow]);
    const [rankedGroups, setRankedGroups] = useState<StockGroup[]>([]);
    const [analysisSectorIds, setAnalysisSectorIds] = useState<string[]>();
    const [rankSector, setRankSector] = useState<number>();
    const sectorRanking = canViewVyvow && stockView === 'sectorRank';
    const ranking = stockView === 'rank';
    const trendsOpen = canViewVyvow && (ranking || stockView === 'trends');
    const analysisTitle = ranking ? 'ranking.title' : 'trends.title';
    const tradeOpen = canViewVyvow && (stockView === 'manual' || stockView === 'quarterly');
    const accountsOpen = canViewVyvow && stockView === 'accounts';
    const backtestOpen = canViewVyvow && stockView === 'backtest';
    const forecastOpen = canViewVyvow && stockView === 'forecast';
    const analysisView = analysisMenu === 'screen' && canViewVyvow ? stockView : listView;
    const rankSymbols = analysisView === 'sectorRank' ? rankedGroups.flatMap(group => group.symbols) : [];
    const rankQuotes = useStockGroupQuotes(rankSymbols);
    const rankWeights = useMemo(() => {
        const caps = new Map(rankQuotes.quotes.map(quote => [stockSymbolCode(quote.symbol), quote.marketCap]));
        return Object.fromEntries(rankedGroups.flatMap(group => group.symbols.map(symbol => [symbol, caps.get(stockSymbolCode(symbol)) ?? 0])));
    }, [rankedGroups, rankQuotes.quotes]);
    const sectorAnalysis = analysisView === 'all' || analysisView === 'overview';
    const screenSelection = analysisMenu === 'screen' && (backtestOpen || forecastOpen || sectorRanking || trendsOpen || tradeOpen);
    const overview = !journalOnly && !sectorRanking && !forecastOpen && !backtestOpen && !accountsOpen && !active && !trendsOpen && !tradeOpen;

    const [directoryState, setDirectoryState] = useState<'loading' | 'ready' | 'error'>(() => symbols.length ? 'ready' : 'loading');
    const [directoryVersion, setDirectoryVersion] = useState(0);
    const [refreshVersion, setRefreshVersion] = useState(0);
    const returnToOverview = useCallback(() => {
        setActive(null);
        setRefreshVersion(0);
    }, []);
    useStockBackShortcut(!!active, returnToOverview);
    const [mapRefreshSeconds, setMapRefreshSeconds] = useState(readMapRefreshSeconds);
    const changeMapRefreshSeconds = (seconds: number) => {
        setMapRefreshSeconds(seconds);
        saveMapRefreshSeconds(seconds);
    };
    const [chartRefreshSeconds, setChartRefreshSeconds] = useState(readChartRefreshSeconds);
    const changeChartRefreshSeconds = (seconds: number) => {
        setChartRefreshSeconds(seconds);
        saveChartRefreshSeconds(seconds);
    };
    const activeSymbol = active?.symbol;
    const sector = parseSectorIndex(activeSymbol ?? '');
    const isSector = !!sector;
    useEffect(() => {
        if (isSector && !canViewVyvow) returnToOverview();
    }, [isSector, canViewVyvow, returnToOverview]);
    const globalIndicator = !!activeSymbol && isGlobalIndicator(activeSymbol);
    const supportsFinancials = !!activeSymbol && supportsStockFinancials(activeSymbol);
    const keepListAnalysis = journalOnly || (screenSelection && (!backtestOpen || supportsFinancials));
    const instrumentMarket = globalIndicator ? 'US' : market;
    const supportsMonthlyTrend = !!active?.trade || (canViewVyvow && !globalIndicator);
    const detailTab = selectedDetailTab === 'monthlyTrend' && !supportsMonthlyTrend ? 'chart' : selectedDetailTab;
    const journal = useTradeJournal(market);
    const journalCloses = useMemo(() => new Map<string, JournalClose>(), [market, journalOnly]);
    const chartVisible = detailTab === 'chart';
    const directory = withMarketIndices(market, symbols, tr);
    const directoryByWatchlistKey = new Map(directory.map(item => [stockWatchlistKey(market, item.symbol), item]));
    const activeListing = active && directoryByWatchlistKey.get(stockWatchlistKey(market, active.symbol));
    const language = i18n.resolvedLanguage ?? i18n.language;
    const sectorDirectory = useMemo(() => canViewVyvow && sectorScope.market === market
        ? withSectorMappings(symbols, sectorScope.sectors) : symbols, [canViewVyvow, market, symbols, sectorScope]);
    const sectorListing = canViewVyvow && active && !isSector
        ? sectorDirectory.find(stock => stock.symbol === (activeListing ?? active).symbol) : undefined;
    const activeSector = canViewVyvow && active && !isSector
        ? directorySector(mergeStockListing(active, sectorListing), language) : undefined;
    const needsAnalysisSectors = sectorAnalysis && !active && (!overview || listView === 'groups');
    const needsSectorMap = canViewVyvow && !marketSectors.length &&
        (needsAnalysisSectors || ((supportsFinancials || journalOnly) && !activeSector));
    useEffect(() => {
        if (!needsSectorMap) return;
        const controller = new AbortController();
        void stockAnalysis.sectorMap('KR', controller.signal, language).then(map => {
            if (!controller.signal.aborted) updateMarketSectors(map.sectors);
        }).catch(() => { /* Stock charts remain usable without sector data. */ });
        return () => controller.abort();
    }, [needsSectorMap, language, updateMarketSectors]);
    const activeExchange = activeListing?.exchange ?? active?.exchange;
    const favoriteStocks = watchlist.entries.flatMap(entry => {
        const item = directoryByWatchlistKey.get(entry);
        return item ? [item] : [];
    });
    const watchlistCount = favoriteStocks.length;
    const journalListings = useMemo(() => new Map(sectorDirectory.map(stock =>
        [stockWatchlistKey(market, stock.symbol), stock])), [market, sectorDirectory]);
    const traded = Array.from(journal.entries.keys()).flatMap((key): StockSymbol[] => {
        if (!key.startsWith(market + ':')) return [];
        const listed = journalListings.get(key) ?? directoryByWatchlistKey.get(key);
        if (listed) return [listed];
        const symbol = key.slice(market.length + 1);
        return [{symbol, name: symbol}];
    });
    const filtered = (watchlistOnly ? favoriteStocks : directory).filter(item => matchesStock(item, query, !!canViewVyvow));
    const resultsId = useId();
    const showStockResults = !journalOnly && listView !== 'groups' && directoryState === 'ready';
    const visibleStocks = showStockResults ? filtered.slice(0, VISIBLE_SYMBOLS) : [];
    const expandedGroup = listView === 'groups' && selectedGroup && !collapsedGroups[selectedGroup.id] ? selectedGroup : undefined;
    const sidebarQuotes = useSidebarQuotes(watchlistOnly ? visibleStocks.map(item => item.symbol) : expandedGroup?.symbols ?? [],
        market, mapRefreshSeconds, expandedGroup && overview ? groupSectors : undefined);
    const {activeIndex, activeOption, moveSelection, selectSymbol, selectedResult, resetSelection} = useStockSearchNavigation(visibleStocks);
    const watchlistDragProps = useStockGroupDrag((source, target) => {
        if (!source.symbol || !target.symbol) return;
        activeOption.current?.blur();
        resetSelection();
        watchlist.reorder(market, source.symbol, target.symbol);
    });
    const updateSearch = (value: string) => {
        resetSelection();
        setQueries(previous => ({...previous, [searchList]: value}));
    };
    const changeListView = (view: typeof listView) => {
        if (view === 'groups' && listView !== 'groups') setSelectedGroupId('');
        resetSelection();
        if (view === 'journal') closeVyvow();
        setAnalysisMenu('list');
        setListView(view);
        setActive(null);
    };

    useEffect(() => {
        const controller = new AbortController();
        const cached = stockSnapshotCache.readSymbols(market, i18n.resolvedLanguage);
        setSymbols(cached ?? []);
        setDirectoryState(cached ? 'ready' : 'loading');
        stockAnalysis.symbols(market, controller.signal, i18n.resolvedLanguage ?? i18n.language).then(result => {
            if (controller.signal.aborted) return;
            setSymbols(result);
            setDirectoryState('ready');
        }).catch(() => {
            if (!controller.signal.aborted && !cached) setDirectoryState('error');
        });
        return () => controller.abort();
    }, [market, directoryVersion, i18n.resolvedLanguage, i18n.language]);

    const {rows: liveRows, loading, priceError, interval, changeInterval, loadOlder, historyRows: liveHistory, historyError, requestContext} =
        useChartPages(active?.snapshot ? undefined : activeSymbol, chartVisible, chartRefreshSeconds, refreshVersion, detailTab === 'history' || detailTab === 'journal',
            !!active?.buyDay || !!active?.sellDay);
    const chartWindow = active?.chartWindow;
    const source = active?.snapshot ?? liveRows;
    const rows = useMemo(() => chartWindow
        ? source?.filter(bar => bar.day >= chartWindow.start && bar.day <= chartWindow.end)
        : source, [source, chartWindow]);
    const historyRows = chartWindow ? rows : liveHistory;
    const monthly = detailTab === 'monthlyTrend';
    const trend = useMonthlyTrend(monthly ? activeSymbol : undefined, refreshVersion);
    const panelError = monthly ? !!trend && !trend.rows : historyError;
    const historyLoading = monthly ? !trend : loading || (!historyRows && !historyError);
    const panelRows = monthly ? trend?.rows : historyRows;

    const changeMarket = (value: string) => {
        if (value === market) return;
        if (!STOCK_MARKETS.includes(value as StockMarket)) return;
        setSelectedGroupId('');
        closeVyvow();
        setMarket(value as StockMarket);
        setFavoriteAnalysisIds([]);
        setJournalAnalysisIds([]);
        saveMarketPreference(value as StockMarket);
        setSymbols([]);
        setDirectoryState('loading');
        setQueries({all: '', watchlist: '', journal: ''});
        resetSelection();
        setActive(null);
        setRefreshVersion(0);
    };

    useStockMarketShortcuts(changeMarket);

    const showDetail = useCallback((item: StockDetail, tab: StockDetailTab = 'chart') => {
        const name = localizeStockName(item.name, i18n.resolvedLanguage ?? i18n.language);
        setDetailTab(tab);
        setActive({...item, name: item.preferred ? `${name} · ${t('stockAnalysis.preferredShare')}` : name});
        setRefreshVersion(0);
    }, [i18n, t]);

    const openSymbol = (item: StockDetail, tab?: StockDetailTab) => {
        if (item.symbol === activeSymbol && item.snapshot === active?.snapshot) return;
        showDetail(item, tab);
    };

    // Keep the context stable when the detail panel opens or closes.
    const openDetail = useCallback((item: StockDetail, tab?: StockDetailTab) => {
        const listed = symbols.find(stock => stock.symbol === item.symbol);
        if (screenSelection && supportsStockFinancials(item.symbol)) {
            setAnalysisIds([item.symbol]);
            if (sectorRanking) setAnalysisSectorIds(undefined);
            // Leaders and decile rows can be outside the final backtest portfolio.
            if (backtestOpen) setBacktestStocks(stocks => stocks.some(stock => stock.symbol === item.symbol)
                ? stocks : [...stocks, {symbol: item.symbol, name: item.name}]);
        }
        showDetail(mergeStockListing(item, listed), tab);
    }, [symbols, showDetail, screenSelection, sectorRanking, backtestOpen]);

    const sidebarToggle = <>
        {!sidebarCollapsed && <PanelResizer className="stock-analysis-sidebar-resizer" onWidthChange={previewSidebarWidth}
            onResizeEnd={width => {if (width !== undefined) updateSidebarWidth(width);}}
            onReset={() => updateSidebarWidth(DEFAULT_SIDEBAR_WIDTH)} getWidth={(event, resizer) => {
                sidebarLayout.current = resizer.closest<HTMLElement>('.workspace-layout');
                const layout = resizer.closest('.workspace-layout-body')!;
                const bounds = layout.getBoundingClientRect();
                const discussionWidth = layout.querySelector('.stock-discussion-container')?.getBoundingClientRect().width ?? 0;
                const maximum = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, bounds.width - discussionWidth - MIN_CHART_WIDTH));
                return Math.max(MIN_SIDEBAR_WIDTH, Math.min(maximum, event.clientX - bounds.left));
            }}/>}
    </>;
    const header = <>

        <div className="stock-analysis-title"><span className="workspace-brand-icon"><ChartLine size={18} aria-hidden="true"/></span><strong>{tr('title')}</strong></div>
        <PinnedIndexBar market={market} onOpen={(targetMarket, item) => {changeMarket(targetMarket); openSymbol(item);}}/>
        <div className="stock-analysis-header-actions">
            <StockFinancialCollection market={market} directory={symbols}/>
            <WorkspaceExitButton className="stock-analysis-exit" onClick={onClose}/>
        </div>
    </>;

    const sidebar = <div className="stock-analysis-sidebar">
        <section className="stock-analysis-market-section" aria-label={tr('market')}>
        <StockMarketSelect value={market} onChange={changeMarket}/>
        <button type="button" className="settings-icon-button" disabled={directoryState === 'loading'}
            title={tr('api.symbols') + ' · ' + tr('refresh')} aria-label={tr('api.symbols') + ' · ' + tr('refresh')}
            onClick={() => {
                stockSnapshotCache.clearSymbols(market);
                setDirectoryVersion(value => value + 1);
            }}><RefreshCw size={15} aria-hidden="true"/></button>
        <button type="button" className="settings-icon-button" aria-label={tr('api.title')} onClick={() => setApiSettingsOpen(true)}><Settings size={16} aria-hidden="true"/></button>
        </section>
        {canViewVyvow && <div className="stock-watchlist-switch trend-menu" role="group" aria-label={tr('KR')}>
            {([
                ['overview', 'trends.overview', MarketOverviewIcon],
                ['backtest', 'backtest.backTest', BacktestIcon],
                ['forecast', 'forecast.title', IndexForecastIcon],
                ['accounts', 'trade.accounts', StockAccountsIcon],
                ['sectorRank', 'sectorRankTitle', SectorRankingIcon],
                ['rank', 'ranking.title', StockRankingIcon],
                ['trends', 'trends.title', InvestorTrendsIcon],
                ['quarterly', 'trade.quarterly', QuarterlyTradeIcon],
                ['manual', 'trade.title', ManualTradeIcon],
            ] as const).map(([view, label, Icon]) => <button key={view} type="button" aria-pressed={!journalOnly && stockView === view}
                title={tr(label)} aria-label={tr(label)} onClick={() => {
                    if (view !== stockView) setRankSector(undefined);
                    if (journalOnly) changeListView('all');
                    setAnalysisMenu('screen');
                    setStockView(view);
                    if (view !== stockView) {setTrendResult(null); setAnalysisIds([]); setAnalysisSectorIds(undefined);}
                    returnToOverview();
                }}><Icon size={17} aria-hidden="true"/></button>)}
        </div>}
        <div className="stock-watchlist-switch stock-list-tabs" role="group" aria-label={tr('listView')}>
            {([
                ['all', 'allStocks', LayoutGrid, null],
                ['watchlist', 'watchlist', Star, watchlistCount],
                ['groups', 'groups.tab', Folders, marketGroups.length],
                ['journal', 'journal.title', TradeJournalIcon, journal.loading ? null : traded.length],
            ] as const).map(([view, label, Icon, count]) =>
                <button key={view} type="button" aria-label={tr(label)} title={tr(label)}
                    aria-pressed={listView === view} onClick={() => changeListView(view)}>
                    <span className="stock-watchlist-tab-icon"><Icon size={17} aria-hidden="true"/>
                        {count !== null && <span className="stock-watchlist-count">{count.toLocaleString(i18n.resolvedLanguage)}</span>}
                    </span>
                </button>)}
        </div>
        {(stockGroups.failed || watchlist.failed) && <button type="button" className="modal-action-cancel" role="status"
            onClick={() => {if (stockGroups.failed) stockGroups.retry(); if (watchlist.failed) watchlist.retry();}}>{tr('preferencesSyncFailed')}</button>}
        {journalOnly && <QuickCalculators kind="returns"/>}
        {listView === 'groups' && <div className="stock-group-list">
            <button type="button" className="modal-action-cancel stock-group-create" onClick={() => setEditingGroup('new')}><Plus size={14} aria-hidden="true"/>{tr('groups.create')}</button>
            {marketGroups.map(group => {
                const mapDetailOpen = overview && mapGroupId === group.id;
                return <div className="stock-group-entry" key={group.id}>
                    <div className="stock-group-list-row" data-selected={selectedGroup?.id === group.id} {...dragProps({groupId: group.id})}>
                        <button type="button" className="stock-group-toggle" aria-pressed={selectedGroup?.id === group.id}
                            aria-expanded={selectedGroup?.id === group.id && !collapsedGroups[group.id]} aria-controls={`stock-group-members-${group.id}`}
                            onClick={() => {
                                setCollapsedGroups(current => ({...current, [group.id]: selectedGroup?.id === group.id ? !current[group.id] : false}));
                                setSelectedGroupId(group.id);
                                setActive(null);
                            }}><ChevronDown size={14} aria-hidden="true"/><span>{group.name}</span></button>
                        <button type="button" className="stock-group-delete" aria-label={tr('groups.deleteNamed', {name: group.name})} onClick={() => setDeletingGroup(group)}><Trash2 size={13}/></button>
                        <button type="button" className="stock-group-edit" aria-label={tr('groups.editNamed', {name: group.name})} onClick={() => setEditingGroup(group)}><Pencil size={13}/></button>
                        {!!group.symbols.length && <button type="button" className="stock-group-map-toggle"
                            aria-pressed={mapDetailOpen} aria-label={tr('groups.mapDetail', {name: group.name})}
                            data-tooltip-disabled=""
                            onClick={() => {
                                setMapGroupId(mapDetailOpen ? undefined : group.id);
                                setActive(null);
                            }}>
                            {mapDetailOpen ? <Minimize2 size={13} aria-hidden="true"/> : <Maximize2 size={13} aria-hidden="true"/>}
                        </button>}
                    </div>
                    <div className="stock-group-members-collapse" data-expanded={selectedGroup?.id === group.id && !collapsedGroups[group.id]}
                        inert={selectedGroup?.id !== group.id || !!collapsedGroups[group.id]} aria-hidden={selectedGroup?.id !== group.id || !!collapsedGroups[group.id]}
                        id={`stock-group-members-${group.id}`}>
                        <div className="stock-group-members-clip"><ul className="stock-group-members">
                        {group.symbols.map(symbol => {
                            const stock = directoryByWatchlistKey.get(stockWatchlistKey(market, symbol)) ?? {symbol, name: symbol};
                            return <li key={symbol} data-selected={activeSymbol === symbol} {...dragProps({groupId: group.id, symbol})}>
                                <button type="button" className="stock-group-member-open" aria-pressed={activeSymbol === symbol} onClick={() => openSymbol(stock)}>
                                    {expandedGroup?.id === group.id
                                        ? <StockSidebarQuote stock={stock} market={market} quote={sidebarQuotes.get(stockSymbolCode(symbol))}/>
                                        : <StockSidebarIdentity stock={stock} market={market}/>}
                                </button>
                                <StockWatchlistButton watchlist={watchlist} market={market} symbol={symbol} name={stock.name}
                                    onRemoveFromGroup={() => stockGroups.removeStock(group.id, symbol)}/>
                            </li>;
                        })}
                        {!group.symbols.length && <li className="stock-group-members-empty">{tr('groups.stocks', {count: 0})}</li>}
                        </ul></div>
                    </div>
                </div>;
            })}
        </div>}
        {!journalOnly && listView !== 'groups' && <div className="stock-analysis-search" onClick={event => {
            if (event.target === event.currentTarget) searchInput.current?.focus();
        }}>
            <Search size={16} aria-hidden="true"/>
            <input ref={searchInput} type="search" aria-label={tr('search')} placeholder={tr('search')} value={query}
                   aria-controls={showStockResults ? resultsId : undefined}
                   onChange={event => updateSearch(event.target.value)}
                   onKeyDown={event => {
                       if (event.key === 'Enter' && !event.nativeEvent.isComposing && selectedResult) {
                           event.preventDefault();
                           openSymbol(selectedResult);
                       } else {
                           moveSelection(event);
                       }
                   }}/>
            {query && <button type="button" className="stock-search-clear" aria-label={t('common:clearSearch')}
                onClick={() => {updateSearch(''); searchInput.current?.focus();}}>
                <X size={14} aria-hidden="true"/>
            </button>}
        </div>}
        {directoryState === 'loading' && <StockLoadingIndicator title={tr('loading')} iconOnly/>}
        {directoryState === 'error' && <>
            <p role="alert">{tr('directoryError')}</p>
            <button className="modal-action-cancel" onClick={() => {
                setDirectoryState('loading');
                setDirectoryVersion(value => value + 1);
            }}>{tr('retry')}</button>
        </>}
        {showStockResults && <>
            <span className="stock-analysis-search-announcement" role="status">
                {activeIndex >= 0 && selectedResult && `${selectedResult.symbol} · ${selectedResult.name}`}
            </span>
            <ul id={resultsId} className="stock-analysis-symbols">
                {visibleStocks.map((item, index) => <li key={item.symbol} data-keyboard-active={index === activeIndex || undefined}
                    {...(watchlistOnly ? watchlistDragProps({groupId: market, symbol: item.symbol}) : {})}>
                    <button type="button" ref={index === activeIndex ? activeOption : undefined} aria-pressed={item.symbol === activeSymbol}
                        onFocus={() => selectSymbol(item.symbol)} onKeyDown={moveSelection} onClick={event => {
                            event.currentTarget.focus({preventScroll: true});
                            openSymbol(item);
                        }}>
                        {watchlistOnly ? <StockSidebarQuote stock={item} market={market} quote={sidebarQuotes.get(stockSymbolCode(item.symbol))}/> :
                            <StockSidebarIdentity stock={item} market={market}/>}
                    </button>
                    <StockWatchlistButton watchlist={watchlist} market={market} symbol={item.symbol} name={item.name}/>
                </li>)}
            </ul>
            {watchlistOnly && !filtered.length && <div className="stock-watchlist-empty">
                <Star size={24} strokeWidth={1.5} aria-hidden="true"/>
                <strong>{tr(watchlistCount ? 'radarNoResults' : 'radarEmpty')}</strong>
                <p>{tr(watchlistCount ? 'radarSearchHint' : 'radarEmptyHint')}</p>
            </div>}
        </>}
    </div>;

    return <>
    {editingGroup && <StockGroupDialog group={editingGroup === 'new' ? undefined : editingGroup} market={market} directory={symbols} existingGroups={marketGroups}
        onClose={() => setEditingGroup(null)} onSave={group => {stockGroups.save(group); setSelectedGroupId(group.id); setActive(null);}}/>}
    {deletingGroup && <ConfirmModal title={tr('groups.deleteNamed', {name: deletingGroup.name})}
        description={tr('groups.deleteDescription')} actionLayout="horizontal"
        options={[{value: 'cancel', label: t('common:cancel')}, {value: 'delete', label: t('common:delete'), variant: 'danger'}]}
        onClose={() => setDeletingGroup(null)} onSelect={value => {
            if (value === 'delete') {
                stockGroups.remove(deletingGroup.id);
                if (selectedGroupId === deletingGroup.id) setSelectedGroupId('');
                if (mapGroupByMarket[market] === deletingGroup.id) setMapGroupId(undefined);
            }
            setDeletingGroup(null);
        }}/>}
    {apiSettingsOpen && <StockApiSettings market={market} onClose={() => setApiSettingsOpen(false)} onSaved={onApiSaved}/>}
    <WorkspaceLayout sidebarWidth={sidebarWidth} sidebarToggle={sidebarToggle} sidebarCollapsed={sidebarCollapsed} sidebarOverlay={sidebarHover} onSidebarMouseEnter={onSidebarHoverEnter} onSidebarMouseLeave={onSidebarHoverLeave} className="stock-analysis" label={tr('title')} header={header} sidebar={sidebar}>
        <div className="stock-analysis-inner has-discussion"><main ref={marketContent} tabIndex={-1} className={`stock-analysis-content${active && detailTab === 'news' ? ' stock-analysis-content-news' : ''}`}>
            <GlobalMarketIndicators market={market} hidden={!overview} onOpen={openSymbol} quotes={globalQuotes} failed={globalQuotesFailed}/>
            {accountsOpen && <div hidden={!!active} className="trend-workspace"><StockAccounts visible={!active}/></div>}
            <StockDirectoryContext.Provider value={directoryByWatchlistKey}>
            <StockDetailContext.Provider value={openDetail}>
            {journalOnly && <div hidden={!!active} className="trend-workspace">
                <TradeJournalOverview closes={journalCloses} key={market} journal={journal} market={market} stocks={traded} directory={sectorDirectory}
                    query={query} onSearch={updateSearch} watchlist={watchlist} onOpen={openSymbol}
                    ready={directoryState === 'ready'} showSector={!!canViewVyvow}/>
            </div>}
            {forecastOpen && <div hidden={!!active} className="trend-workspace"><IndexForecast watchlist={watchlist} onStocks={updateForecastStocks}/></div>}
            {backtestOpen && <div hidden={!!active} className="trend-workspace"><Backtest onStocks={setBacktestStocks}/></div>}
            {tradeOpen && <div hidden={!!active} className="trend-workspace"><TradeWorkspace onStocks={setTradeStocks} key={stockView} mode={stockView} watchlist={watchlist} visible={!active}/></div>}
            {sectorRanking && <div hidden={!!active} className="trend-workspace">
                <SectorRanking onGroups={setRankedGroups} directory={symbols} watchlist={watchlist} onMembers={id => {
                    setRankSector(id);
                    setTrendResult(null);
                    setAnalysisIds([]);
                    setAnalysisMenu('screen');
                    setStockView('rank');
                }}/>
            </div>}
            {trendsOpen && <div hidden={!!active} className="trend-workspace">
                <InvestorTrends initialSector={rankSector} key={stockView} ranking={ranking} watchlist={watchlist} result={trendResult} onResult={setTrendResult}/>
            </div>}
            {overview && (showEmptyGroups
                ? <div className="stock-watchlist-empty"><strong>{tr('groups.empty')}</strong><p>{tr('groups.emptyHint')}</p>
                    <button type="button" className="modal-action-cancel" onClick={() => setEditingGroup(marketGroups.length === 1 ? marketGroups[0] : 'new')}>{tr(marketGroups.length === 1 ? 'groups.edit' : 'groups.create')}</button></div>
                : <StockSectorMap canViewVyvow={canViewVyvow} refreshSeconds={mapRefreshSeconds} onRefreshChange={changeMapRefreshSeconds}
                    key={`${market}:${i18n.resolvedLanguage}:${listView === 'groups' ? 'groups' : 'market'}`} market={market} onOpen={openSymbol} directory={symbols} onCaptureChange={registerMapCapture} onAttachMarketSummary={attachMarketSummary} onSectorsChange={listView === 'groups' ? updateGroupSectors : updateMarketSectors} stockGroups={listView === 'groups' ? marketGroups : undefined} selectedGroupId={mapGroupId} onSelectedGroupChange={setMapGroupId}/>)}
            {active && <div className="stock-analysis-heading">
                <div className="stock-analysis-chart-title"><button type="button" className="stock-analysis-back" aria-label={tr(journalOnly ? 'journal.title' : sectorRanking ? 'sectorRankTitle' : forecastOpen ? 'forecast.title' : backtestOpen ? 'backtest.backTest' : accountsOpen ? 'trade.accounts' : trendsOpen ? analysisTitle : tradeOpen ? stockView === 'quarterly' ? 'trade.quarterly' : 'trade.title' : 'sectorMap')} aria-keyshortcuts="Meta+ArrowLeft Control+ArrowLeft" onClick={returnToOverview}><ArrowLeft size={16} aria-hidden="true"/></button>
                    {sector ? <>
                        <h1>{active.name}</h1>
                        <SectorMembers key={sector.id} id={sector.id} name={active.name} directory={sectorDirectory} loading={directoryState === 'loading'} onOpen={openSymbol}/>
                        <SectorWeightSelect value={sector.weight}
                            onChange={weight => openSymbol({...active, symbol: sectorIndexSymbol(sector.id, weight)}, detailTab)}/>
                    </> : <>
                    <h1><StockInstrumentTitle symbol={active.symbol} name={active.name}/></h1>
                    {instrumentMarket === 'KR' && <>
                        {activeExchange && <StockExchangeBadge exchange={activeExchange} full/>}
                        <StockIndexBadges indices={activeListing?.indices ?? active.indices}/>
                        {activeSector && <SectorButton label={activeSector.name}
                            ariaLabel={t('stockAnalysis.openIndexChart', {name: activeSector.name})}
                            onClick={() => openSymbol(activeSector)}/>}
                    </>}
                    {!globalIndicator && <StockWatchlistButton watchlist={watchlist} market={market} symbol={active.symbol} name={active.name}/>}
                    <GlobalMarketRiskBadge quote={globalQuotes.find(quote => quote.symbol === active.symbol)}/>
                    <StockExternalLinks market={market} symbol={active.symbol}/>
                    </>}</div>
                <div className="stock-analysis-header-actions">
                <div className="stock-analysis-comparison-action" hidden={detailTab !== 'chart'} ref={setComparisonTarget}/>
                {!isSector && detailTab === 'chart' && <StockRefreshInterval seconds={chartRefreshSeconds} onChange={changeChartRefreshSeconds}/>}
                {active && <button type="button" className="modal-action-cancel stock-analysis-refresh" aria-label={tr('refresh')} disabled={loading} onClick={() => {
                    setRefreshVersion(value => value + 1);
                }}><RefreshCw size={16} aria-hidden="true"/></button>}
                </div>
            </div>}
            {active && <StockDetailTabs supportsNews={!isSector} monthly={supportsMonthlyTrend} active={detailTab} onChange={setDetailTab} supportsFinancials={supportsFinancials}/>}
            {active && detailTab === 'journal' && <TradeJournal key={active.symbol} journal={journal}
                closingPrice={historyRows ? historyClose(historyRows, lastClosedDay(instrumentMarket)) ?? null : historyError ? null : undefined}
                stockKey={stockWatchlistKey(market, active.symbol)} currency={stockCurrencies[market]}/>}
            </StockDetailContext.Provider>
            </StockDirectoryContext.Provider>
            {active && <div className="stock-analysis-detail-panel" hidden={detailTab !== 'chart'}>
            <div className="stock-analysis-chart-stage" aria-busy={loading}>
            {loading && <StockLoadingIndicator title={active.name} overlay={!!rows?.length} iconOnly/>}
            {priceError && <p role="alert">{tr('historyError')}</p>}
            {rows?.length === 0 && !loading && !priceError && <p>{tr('noPrices')}</p>}
            {active && !!rows?.length && <StockPriceChart closeOnly={isSector} backtest={backtestOpen && !!active.buyDay} fitBacktest={!!chartWindow} targetDay={active.targetDay} targetPrice={active.targetPrice} buyDay={active.buyDay} sellDay={active.sellDay} exchange={active.exchange} history={historyRows} requestHistory={requestContext} interval={interval} onIntervalChange={changeInterval} loadOlder={loadOlder} captureChart={captureChart} key={backtestOpen ? `backtest:${active.symbol}:${active.buyDay}:${active.sellDay}` : active.symbol} symbol={active.symbol} name={active.name} rows={rows} market={instrumentMarket} colorMarket={market} directory={symbols} directoryMarket={market} comparisonTarget={comparisonTarget} autoRefreshEnabled={!isSector && chartVisible && !loading} refreshSeconds={chartRefreshSeconds} manualRefreshVersion={refreshVersion} label={tr('dailyPrices')}/>}
            </div>
            <footer className="stock-chart-attribution stock-analysis-caption">
                <span>{globalIndicator ? tr('globalIndicators.source') : tr('source')}</span>
                <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™ · © 2025 TradingView, Inc.</a>
            </footer></div>}
            {active && <div className="stock-analysis-detail-panel" hidden={detailTab !== 'history' && detailTab !== 'monthlyTrend'} aria-busy={historyLoading}>
                {historyLoading && <StockLoadingIndicator title={active.name} iconOnly/>}
                {panelError && <p role="alert">{tr('historyError')}</p>}
                {panelRows?.length === 0 && !historyLoading && !panelError && <p>{tr('noPrices')}</p>}
                {monthly ? !!trend?.rows?.length && <MonthlyTrend rows={trend.rows} name={active.name} symbol={active.symbol}/>
                    : !!historyRows?.length && <StockHistory separateTradingValue={isSector} key={active.symbol} rows={historyRows} market={market}/>}
            </div>}
            {active && supportsFinancials && detailTab === 'financials' && <div className="stock-analysis-detail-panel">
                <StockFinancials key={`${active.symbol}:${refreshVersion}`} symbol={active.symbol} market={market} attachment={attachMarketSummary}/>
            </div>}
            {active && detailTab === 'news' && <div className="stock-analysis-detail-panel">
                <StockNews key={`${active.symbol}:${refreshVersion}`} symbol={active.symbol} attachment={attachMarketSummary?.attachNews}/>
            </div>}
        </main>
        {receivedStockList && <StockListShareDialog key={receivedStockList.market} share={receivedStockList} groups={stockGroups.groups}
            directory={receivedStockList.market === market ? symbols : undefined}
            ready={(!receivedStockList.favorites.length || watchlist.loaded) && (!receivedStockList.groups.length || stockGroups.loaded)}
            onClose={() => setReceivedStockList(null)} onApply={overwrite => {
                const merged = mergeSharedStockLists(watchlist.entries, stockGroups.groups, receivedStockList, overwrite);
                if (!merged) return false;
                const saves = [];
                if (receivedStockList.favorites.length && (watchlist.failed || merged.entries.length !== watchlist.entries.length)) {
                    saves.push(watchlist.setEntries(merged.entries));
                }
                if (receivedStockList.groups.length && (stockGroups.failed || JSON.stringify(merged.groups) !== JSON.stringify(stockGroups.groups))) {
                    saves.push(stockGroups.setGroups(merged.groups));
                }
                setReceivedStockList(null);
                void Promise.all(saves).then(results => {
                    if (!results.every(Boolean)) {
                        toast.error(tr('shareLists.saveFailed'));
                        return;
                    }
                    changeMarket(receivedStockList.market);
                    changeListView(receivedStockList.favorites.length ? 'watchlist' : 'groups');
                    if (receivedStockList.favorites.length) setQueries(previous => ({...previous, watchlist: ''}));
                    toast.success(tr('shareLists.applied'));
                });
                return true;
            }}/>}
        <StockDiscussionPanel promptMenu={analysisView} workspaceFocusTarget={marketContent} stockListShares={stockListShares} onOpenStockList={openStockList}
            market={active ? instrumentMarket : market} directory={symbols}
            captureMarketSummary={(overview && !showEmptyGroups) || (active && supportsFinancials && detailTab === 'financials') ? captureSummary : undefined}
            onMarketSummaryAttachmentChange={registerMarketSummaryAttachment}
            captureMap={overview && !showEmptyGroups ? captureMap : null}
            captureChart={(active && detailTab === 'chart' && rows?.length) ? captureChart : undefined}
            renderAnalysis={visibility => {
                if (active && !keepListAnalysis) return <StockDiscussionSidebar {...visibility} key={`${market}:${active.symbol}`}
                    stock={active} market={instrumentMarket} directory={symbols} priceRows={historyRows ?? []} onRequestDates={requestContext}
                    captureChart={detailTab === 'chart' ? captureChart : undefined}/>;
                if (analysisView === 'journal') return <StockSelectionDiscussion {...visibility} key={`journal:${market}`}
                    market={market} stocks={traded} title={tr('journal.title')}
                    loadJournalPrices={journalPriceLoader(market, journal.entries, journalCloses)}
                    ids={journalAnalysisIds} onChange={setJournalAnalysisIds}/>;
                if (analysisView === 'accounts' || analysisView === 'backtest') {
                    return <StockSelectionDiscussion {...visibility} key={analysisView} ids={analysisIds} onChange={setAnalysisIds}
                        stocks={accountsOpen ? symbols : backtestStocks} title={tr(accountsOpen ? 'trade.accounts' : 'backtest.backTest')}/>;
                }
                if (analysisMenu === 'screen' && (forecastOpen || trendsOpen || tradeOpen)) {
                    const title = tr(forecastOpen ? 'forecast.title' : trendsOpen ? analysisTitle : stockView === 'quarterly' ? 'trade.quarterly' : 'trade.title');
                    const stocks = forecastOpen ? forecastStocks : trendsOpen ? (trendResult?.trendItems ?? []).map(item => ({
                        symbol: item.stocksNo, name: i18n.resolvedLanguage === 'ko' ? item.name : item.nameEn || item.name,
                    })) : tradeStocks;
                    return <StockSelectionDiscussion {...visibility} key={stockView} ids={analysisIds} onChange={setAnalysisIds} stocks={stocks} title={title}
                        tradePrices={tradeOpen ? tradeStocks : undefined} result={trendsOpen ? trendResult : undefined}/>;
                }
                if (analysisView === 'watchlist') return <StockSelectionDiscussion {...visibility} key={`watchlist:${market}`}
                    market={market} stocks={favoriteStocks} title={tr('watchlist')}
                    ids={favoriteAnalysisIds} onChange={setFavoriteAnalysisIds}/>;
                if (analysisView === 'groups') return <StockGroupDiscussionPanel {...visibility} key={`groups:${market}`}
                    groups={marketGroups} market={market} directory={symbols}
                    weights={Object.fromEntries(groupSectors.flatMap(sector => sector.stocks.map(stock => [stock.symbol, stock.weight])))}/>;
                if (analysisView === 'sectorRank') return <StockGroupDiscussionPanel {...visibility} key="sectorRank"
                    scopeType="sector" market={market} directory={symbols} groups={rankedGroups}
                    selection={{selectedIds: analysisSectorIds, setSelectedIds: setAnalysisSectorIds,
                        stockIds: analysisIds, setStockIds: setAnalysisIds}}
                    weights={rankWeights}
                    emptyMessage={rankQuotes.loading ? tr('loading') : rankQuotes.failed ? tr('connection.failed') : undefined}
                    allLabel={tr('sectorRankTitle')}/>;
                return <StockGroupDiscussionPanel {...visibility} key={`sectors:${market}`} scopeType="sector" market={market} directory={symbols}
                    weights={Object.fromEntries(marketSectors.flatMap(sector => sector.stocks.map(stock => [stock.symbol, stock.weight])))}
                    groups={marketSectors.map(sector => ({id: sector.name, market,
                        name: t(`stockAnalysis.sectorNames.${sector.name}`, {defaultValue: sector.name, ...(market === 'US' ? {lng: 'en'} : {})}),
                        symbols: sector.stocks.map(stock => stock.symbol)}))}/>;
            }}/>
        </div>
    </WorkspaceLayout></>;
}
