import {fitSectorTickers} from './sectorTicker';
import {formatStockDate} from './formatStockDate';
import type {MarketSummaryAttachmentAction} from '../common/CommunityChat/CommunityChat';
import {useEffect, useLayoutEffect, useId, useMemo, useRef, useState, type CSSProperties} from 'react';
import {hierarchy, treemap, type HierarchyRectangularNode} from 'd3-hierarchy';
import {sectorIndexSymbol} from '../../utils/stockSymbols';
import {ChartNoAxesCombined, ArrowLeft, ChevronDown, Folders, LayoutGrid} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {stockSnapshotCache} from '../../services/stockSnapshotCache';
import {stockAnalysis, type MarketSector, type MarketSectorMap, type SectorStock, type StockMarket, type StockSymbol} from '../../services/stockAnalysis';
import StockLoadingIndicator from './StockLoadingIndicator';
import useMarketIndexQuotes from './useMarketIndexQuotes';
import {QuarterReports} from './KoreaMarketSummary';
import MarketIndexSummary from './MarketIndexSummary';
import {US_PREMARKET_LEAD_SECONDS} from './marketOpeningCountdown';
import MarketOpenCountdown, {UsMarketHoursHelp} from './MarketOpenCountdown';
import NewYorkClock from './NewYorkClock';
import StockSparkline from './StockSparkline';
import useSectorSparklines, {usePrefetchSectorSparklines} from './useSectorSparklines';
import {isMarketWeekend} from './marketRefresh';
import StockRefreshInterval from './StockRefreshInterval';
import type {StockGroup} from './useStockGroups';
import useStockGroupQuotes from './useStockGroupQuotes';
import {buildGroupSectors} from './groupMapData';
import {buildSectorMapTree, stockIndustry, UNCLASSIFIED_INDUSTRY, SECTOR_HEADER_HEIGHT, INDUSTRY_HEADER_HEIGHT, mapHeaderHeight, weightSectorMapTree, type MapNode} from './sectorMapLayout';
import {formatPremarketQuoteDate} from './premarketDisplay';
import useSectorPreviewPosition, {PREVIEW_POINTER_GAP} from './useSectorPreviewPosition';
import {SECTOR_MAP_STOCK_LIMIT, sortPreviewStocks} from './sectorPreviewSort';
import usePreviewSortModifier from './usePreviewSortModifier';
import useMarketOpeningRefresh from './useMarketOpeningRefresh';
import StockMapSearchDialog from './StockMapSearchDialog';
import {getTopmostModalOverlay} from '../common/ModalOverlay/modalStack';
import {captureSectorMap} from './sectorMapSnapshot';
import StockChatAttachmentButton from './StockChatAttachmentButton';
import './StockSectorMap.css';

function tileStyle(node: HierarchyRectangularNode<MapNode>, width: number, height: number) {
    return {left: `${node.x0 / width * 100}%`, top: `${node.y0 / height * 100}%`,
        width: `${(node.x1 - node.x0) / width * 100}%`, height: `${(node.y1 - node.y0) / height * 100}%`};
}

function tileColor(change: number | null, market: StockMarket) {
    if (!change) return 'var(--stock-map-neutral)';
    const tone = Math.min(Math.abs(change) / (market === 'KR' ? 6 : 3), 1);
    const direction = change > 0 ? '--stock-map-up' : '--stock-map-down';
    return `color-mix(in srgb, var(${direction}) ${Math.round(24 + tone * 76)}%, var(--stock-map-neutral))`;
}

const PREVIEW_PANEL_WIDTH = 440;
const PREVIEW_PANEL_MARGIN = 8;
const MARKET_INDICES_COLLAPSED_STORAGE_KEY = 'vyact:stock-analysis:market-indices-collapsed';

export function SectorPreview({sector, focused, market, day, premarket = false, customName = false, sortByChange = false}: {sortByChange?: boolean; sector: MarketSector; focused?: SectorStock; market: StockMarket; day: string; premarket?: boolean; customName?: boolean}) {
    const {t, i18n} = useTranslation('main');
    const entries = sortPreviewStocks(sector.stocks, sortByChange, SECTOR_MAP_STOCK_LIMIT);
    const histories = useSectorSparklines([...new Set([...entries.map(stock => stock.symbol), ...(focused ? [focused.symbol] : [])])], day);
    const percent = new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
    });
    const price = new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'currency', currency: {US: 'USD', KR: 'KRW', JP: 'JPY', TW: 'TWD', HK: 'HKD', CN: 'CNY'}[market], currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: market === 'US' ? 2 : 0, maximumFractionDigits: market === 'KR' ? 0 : 2,
    });
    const focusedChange = focused && <strong data-direction={focused.change == null || focused.change === 0 ? 'flat' : focused.change > 0 ? 'up' : 'down'}>
        {focused.change == null ? '—' : percent.format(focused.change / 100)}
    </strong>;
    return <div className="stock-sector-preview" data-market={market}>
        <div className="stock-sector-preview-heading">
            {premarket && <span className="stock-sector-preview-session">{t('stockAnalysis.premarket.label')}</span>}
            <strong className="stock-sector-preview-title">{customName ? sector.name : t(`stockAnalysis.sectorNames.${sector.name}`, {defaultValue: sector.name, ...(market === 'US' ? {lng: 'en'} : {})})}</strong>
        </div>
        {focused && <div className="stock-sector-preview-selected">
            <div className="stock-sector-preview-selected-quote" data-premarket={premarket || undefined}>
                <strong className="stock-sector-preview-selected-symbol">{market === 'US' ? focused.symbol : focused.name}</strong>
                <StockSparkline closes={histories[focused.symbol]} change={premarket ? focused.regularChange : focused.change}/>
                {premarket ? <div className="stock-sector-preview-session-quotes">
                    <small>{t('stockAnalysis.premarket.label')}</small>
                    <span>{focused.price == null ? '—' : price.format(focused.price)}</span>
                    {focusedChange}
                    <small title={t('stockAnalysis.premarket.regularClose')}>{t('stockAnalysis.premarket.regularLabel')}</small>
                    <small aria-label={t('stockAnalysis.premarket.regularClose')}>
                        {focused.regularPrice == null ? '—' : price.format(focused.regularPrice)}
                    </small>
                    <small aria-label={t('stockAnalysis.premarket.regularChange')}>
                        {focused.regularChange == null ? '—' : percent.format(focused.regularChange / 100)}
                    </small>
                </div> : <><span>{focused.price == null ? '—' : price.format(focused.price)}</span>{focusedChange}</>}

            </div>
            <span className="stock-sector-preview-selected-name">{market === 'US' ? focused.name : focused.symbol}</span>

        </div>}
        <ul style={{'--stock-preview-row-count': entries.length} as CSSProperties}>
            {entries.map(stock => <li key={stock.symbol} className={stock.symbol === focused?.symbol ? 'focused' : undefined}>
                <span className="stock-sector-preview-symbol">{market === 'US' ? stock.symbol : stock.name}</span>
                <StockSparkline closes={histories[stock.symbol]} change={premarket ? stock.regularChange : stock.change}/>
                <span>{stock.price == null ? '—' : price.format(stock.price)}</span>
                <strong data-direction={stock.change == null || stock.change === 0 ? 'flat' : stock.change > 0 ? 'up' : 'down'}>
                    {stock.change == null ? '—' : percent.format(stock.change / 100)}
                </strong>
            </li>)}
        </ul>
    </div>;
}

export default function StockSectorMap({canViewVyvow, refreshSeconds, onRefreshChange, market, onOpen, directory = [], stockGroups, selectedGroupId, onSelectedGroupChange, onSectorsChange, onCaptureChange, onAttachMarketSummary}: {canViewVyvow?: boolean; refreshSeconds: number; onRefreshChange: (seconds: number) => void; onAttachMarketSummary?: MarketSummaryAttachmentAction | null; onCaptureChange?: (capture: (() => HTMLCanvasElement | null) | null) => void; onSectorsChange?: (sectors: MarketSector[]) => void;market: StockMarket; onOpen: (item: StockSymbol) => void; directory?: StockSymbol[]; stockGroups?: StockGroup[]; selectedGroupId?: string; onSelectedGroupChange: (id: string | undefined) => void}) {
    const {t, i18n} = useTranslation('main');
    const [snapshot, setSnapshot] = useState<MarketSectorMap | undefined>(() => stockSnapshotCache.readMap(market, i18n.resolvedLanguage));
    const [dailyLayout, setDailyLayout] = useState(snapshot);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [nextRegularOpen, setNextRegularOpen] = useState<number>();
    const regularOpeningRefresh = useMarketOpeningRefresh(nextRegularOpen, market);
    const premarketOpeningRefresh = useMarketOpeningRefresh(market === 'US' && nextRegularOpen
        ? nextRegularOpen - US_PREMARKET_LEAD_SECONDS : undefined, market);
    const openingRefreshVersion = regularOpeningRefresh + premarketOpeningRefresh;
    const indices = useMarketIndexQuotes([market], refreshSeconds, openingRefreshVersion);
    const koreaSummary = market === 'KR' ? indices.find(index => index.symbol === 'KS11')?.koreaSummary : undefined;
    const [marketIndicesExpanded, setMarketIndicesExpanded] = useState(() => {
        try {return localStorage.getItem(MARKET_INDICES_COLLAPSED_STORAGE_KEY) !== 'true';}
        catch {return true;}
    });
    const marketIndicesId = useId();
    const [selectedMarketSector, setSelectedMarketSector] = useState<string>();
    const selectedScope = stockGroups ? selectedGroupId : selectedMarketSector;
    const setSelectedScope = stockGroups ? onSelectedGroupChange : setSelectedMarketSector;
    const [selectedIndustry, setSelectedIndustry] = useState<string>();
    const {sortByChange, trackSortModifier} = usePreviewSortModifier();
    const [preview, setPreview] = useState<{sectorName: string; industryName?: string; remainder?: boolean; symbol?: string}>();
    const [size, setSize] = useState({width: 0, height: 0});
    const [mapSearchOpen, setMapSearchOpen] = useState(false);
    const [locatedStock, setLocatedStock] = useState<{symbol: string; version: number}>();
    const searchTrigger = useRef<HTMLElement | null>(null);
    const locationMarker = useRef<HTMLDivElement>(null);
    const surface = useRef<HTMLDivElement>(null);
    const previewPanel = useRef<HTMLElement>(null);
    const previewTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => () => clearTimeout(previewTimer.current), []);
    useEffect(() => {
        clearTimeout(previewTimer.current);
        setPreview(undefined);
    }, [selectedScope]);
    const {width, height} = size;
    const format = new Intl.NumberFormat(i18n.resolvedLanguage, {
        style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
    });
    const changeText = (change: number | null) => change === null ? '—' : format.format(change / 100);

    useEffect(() => {
        setPreview(undefined);
        const cached = stockSnapshotCache.readMap(market, i18n.resolvedLanguage);
        setSnapshot(cached);
        setDailyLayout(cached);
        setSelectedMarketSector(undefined);
        setSelectedIndustry(undefined);
        setFailed(false);
    }, [market, attempt, i18n.resolvedLanguage]);


    useEffect(() => {
        const node = surface.current;
        if (!node) return;
        const observer = new ResizeObserver(([entry]) => {
            const {width, height} = entry.contentRect;
            setSize({width, height});
        });
        observer.observe(node);
        return () => observer.disconnect();
    }, []);

    const groupSymbols = [...new Set(stockGroups?.flatMap(group => group.symbols) ?? [])];
    const groupQuoteState = useStockGroupQuotes(groupSymbols, refreshSeconds);
    const localizedSectors = useMemo(() => {
        const names = new Map(directory.map(item => [item.symbol, item.name]));
        if (stockGroups) return buildGroupSectors(stockGroups, groupQuoteState.quotes, directory);
        return snapshot?.sectors.map(sector => ({...sector, stocks: sector.stocks.map(stock =>
            ({...stock, name: names.get(stock.symbol) ?? stock.name}))}));
    }, [snapshot, directory, stockGroups, groupQuoteState.quotes]);
    useEffect(() => {
        onSectorsChange?.(localizedSectors ?? []);
    }, [localizedSectors, stockGroups, onSectorsChange]);
    const selectedSectorName = stockGroups ? stockGroups.find(group => group.id === selectedScope)?.name : selectedScope;
    const selectedSector = localizedSectors?.find(sector => sector.name === selectedSectorName);
    const zoomToSector = (sector: MarketSector, industry?: string) => {
        clearTimeout(previewTimer.current);
        setPreview(undefined);
        setSelectedScope(stockGroups ? stockGroups.find(group => group.name === sector.name)?.id : sector.name);
        setSelectedIndustry(industry);
    };
    const chartsEnabled = canViewVyvow && !stockGroups;
    const chartButton = (sector: MarketSector) => chartsEnabled && sector.sectorId ?
        <button type="button" className="sector-chart-open" aria-label={t('stockAnalysis.openIndexChart', {name: sector.name})}
            onClick={() => {clearTimeout(previewTimer.current); setPreview(undefined); onOpen({symbol: sectorIndexSymbol(sector.sectorId!), name: sectorName(sector.name)});}}>
            <ChartNoAxesCombined size={14} aria-hidden="true"/>
        </button> : null;
    const sectorName = (name: string) => stockGroups ? name : t(`stockAnalysis.sectorNames.${name}`, {defaultValue: name, ...(market === 'US' ? {lng: 'en'} : {})});
    const dailySymbols = useMemo(() => {
        if (!dailyLayout?.layoutVersion) return '';
        const tree = buildSectorMapTree(dailyLayout.sectors, undefined, market === 'US');
        return hierarchy(tree).leaves().flatMap(node => node.data.stock ? [node.data.stock.symbol] : [])
            .sort().join(',');
    }, [dailyLayout, market]);

    useEffect(() => {
        if (stockGroups) return;
        const controller = new AbortController();
        let refreshing = false;
        const refresh = (initial = false) => {
            if (!initial && isMarketWeekend(market)) return;
            if (refreshing) return;
            refreshing = true;
            return stockAnalysis.sectorMap(market, controller.signal, i18n.resolvedLanguage ?? i18n.language, dailySymbols).then(result => {
            if (!controller.signal.aborted) {
                stockSnapshotCache.writeMap(market, result, i18n.resolvedLanguage);
                setSnapshot(result);
                setDailyLayout(current => result.layoutVersion && current?.layoutVersion === result.layoutVersion ? current : result);
                setFailed(false);
            }
        }).catch(() => {
            if (!controller.signal.aborted) setFailed(true);
        }).finally(() => { refreshing = false; });
        };
        void refresh(true);
        const interval = window.setInterval(() => {void refresh();}, refreshSeconds * 1000);
        return () => {
            controller.abort();
            window.clearInterval(interval);
        };
    }, [market, attempt, refreshSeconds, openingRefreshVersion, i18n.resolvedLanguage, i18n.language, dailySymbols, stockGroups]);

    const industrySector = useMemo(() => {
        if (!selectedSector || !selectedIndustry) return;
        const sector = localizedSectors?.find(item => item.name === selectedSector.name);
        const stocks = sector?.stocks.filter(stock => stockIndustry(stock) === selectedIndustry);
        if (sector && stocks?.length) return {...sector, stocks};
    }, [localizedSectors, selectedSector, selectedIndustry]);

    const layout = useMemo(() => {
        if (!localizedSectors || width <= 0 || height <= 0) return;
        const tree = industrySector
            ? buildSectorMapTree([industrySector], industrySector, false)
            : buildSectorMapTree(localizedSectors, selectedSector, market === 'US' && !stockGroups, undefined, !stockGroups, stockGroups ? Infinity : SECTOR_MAP_STOCK_LIMIT);
        const root = weightSectorMapTree(tree, !!selectedSector);
        return treemap<MapNode>().size([width, height]).round(true).paddingInner(2)
            .paddingTop(mapHeaderHeight)(root);
    }, [localizedSectors, selectedSector, industrySector, width, height, market, stockGroups]);

    useLayoutEffect(() => {
        if (market !== 'US' || !surface.current || !layout) return;
        const element = surface.current;
        const fit = () => fitSectorTickers(element);
        fit();
        document.fonts.addEventListener('loadingdone', fit);
        return () => document.fonts.removeEventListener('loadingdone', fit);
    }, [market, layout]);
    const mapTiles = useMemo(() => layout?.leaves() ?? [], [layout]);
    const visibleTiles = useMemo(() => mapTiles.filter(node =>
        (node.data.stock || node.data.sector) && node.x1 > node.x0 && node.y1 > node.y0), [mapTiles]);
    const searchableStocks = useMemo(() => {
        const bySymbol = new Map<string, SectorStock>();
        for (const {data: {stock}} of mapTiles) {
            if (stock) bySymbol.set(stock.symbol, stock);
        }
        return [...bySymbol.values()].sort((a, b) => a.symbol.localeCompare(b.symbol, i18n.resolvedLanguage, {numeric: true}));
    }, [mapTiles, i18n.resolvedLanguage]);
    const locatedTile = locatedStock && visibleTiles.find(node => node.data.stock?.symbol === locatedStock.symbol);

    useEffect(() => {
        const openMapSearch = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) ||
                event.altKey || event.shiftKey || event.key.toLowerCase() !== 'f' ||
                !surface.current?.getClientRects().length || !searchableStocks.length) return;
            const overlay = getTopmostModalOverlay();
            if (overlay && !overlay.contains(surface.current) && !overlay.querySelector('.stock-map-search-dialog')) return;
            event.preventDefault();
            if (overlay?.querySelector('.stock-map-search-dialog')) {
                overlay.querySelector<HTMLInputElement>('input[type="search"]')?.select();
                return;
            }
            searchTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            clearTimeout(previewTimer.current);
            setPreview(undefined);
            setMapSearchOpen(true);
        };
        window.addEventListener('keydown', openMapSearch);
        return () => window.removeEventListener('keydown', openMapSearch);
    }, [searchableStocks.length]);

    useEffect(() => {
        if (locatedTile) locationMarker.current?.scrollIntoView({block: 'nearest', inline: 'nearest'});
    }, [locatedStock, locatedTile]);

    const closeMapSearch = () => {
        setMapSearchOpen(false);
        searchTrigger.current?.focus({preventScroll: true});
    };

    const historyDay = stockGroups ? groupQuoteState.quotes.map(quote => quote.date).sort().slice(-1)[0] ?? '' : snapshot?.quoteDate ?? snapshot?.date ?? '';
    const prefetchSymbols = useMemo(() => [...new Set((layout?.children ?? []).flatMap(group => group.leaves()
        .map(node => node.data.stock).filter((stock): stock is SectorStock => !!stock)
        .sort((a, b) => b.weight - a.weight).slice(0, SECTOR_MAP_STOCK_LIMIT).map(stock => stock.symbol)))], [layout]);
    usePrefetchSectorSparklines(prefetchSymbols, historyDay);

    const industryName = (name: string) => name === UNCLASSIFIED_INDUSTRY ? t('stockAnalysis.industryUnclassified') : name;

    const previewSector = localizedSectors?.find(sector => sector.name === preview?.sectorName);
    const previewStock = previewSector?.stocks.find(stock => stock.symbol === preview?.symbol);
    const showPreview = (sector: MarketSector, stock?: SectorStock, industryName?: string, remainder = false, isLocatedTileHover = false) => {
        clearTimeout(previewTimer.current);
        const nextPreview = {sectorName: sector.name, industryName, remainder, symbol: stock?.symbol};
        if (isLocatedTileHover) {
            setLocatedStock(undefined);
            setPreview(nextPreview);
            return;
        }
        if (locatedTile) return;
        previewTimer.current = setTimeout(() => setPreview(nextPreview), 70);
    };
    const industryAnchor = preview?.industryName ? layout?.descendants().find(node => node.data.industry?.name === preview.industryName && node.data.industry?.sector.name === preview.sectorName) : undefined;
    const remainderAnchor = preview?.remainder ? layout?.children?.find(node => node.data.remainder && node.data.sector?.name === preview.sectorName) : undefined;
    const previewAnchor = industryAnchor ?? remainderAnchor ?? (selectedSector
        ? layout?.leaves().find(node => node.data.stock?.symbol === preview?.symbol)
        : layout?.children?.find(node => node.data.sector?.name === preview?.sectorName));
    const previewWidth = Math.max(0, Math.min(PREVIEW_PANEL_WIDTH, width - PREVIEW_PANEL_MARGIN * 2));
    const rightSpace = width - (previewAnchor?.x1 ?? width);
    const leftSpace = previewAnchor?.x0 ?? 0;
    const placeOnRight = rightSpace >= previewWidth + PREVIEW_POINTER_GAP
        || (leftSpace < previewWidth + PREVIEW_POINTER_GAP && rightSpace >= leftSpace);
    const preferredLeft = placeOnRight
        ? (previewAnchor?.x1 ?? 0) + PREVIEW_POINTER_GAP
        : (previewAnchor?.x0 ?? width) - previewWidth - PREVIEW_POINTER_GAP;
    const previewLeft = Math.max(PREVIEW_PANEL_MARGIN,
        Math.min(preferredLeft, width - previewWidth - PREVIEW_PANEL_MARGIN));

    const pointerPosition = useSectorPreviewPosition(surface, previewPanel, width, height, previewWidth,
        preview ? `${preview.sectorName}:${preview.industryName ?? ''}:${preview.symbol ?? ''}:${preview.remainder}` : undefined);
    const previewContent = preview?.remainder && remainderAnchor?.data.sector ? {...remainderAnchor.data.sector,
        name: sectorName(preview.sectorName),
    } : previewSector && preview?.industryName && industryAnchor?.data.industry ? {...previewSector,
        name: industryName(preview.industryName),
        stocks: industryAnchor.data.industry.stocks,
    } : previewSector && industrySector && selectedIndustry ? {...industrySector, name: industryName(selectedIndustry)} : previewSector;
    const premarket = market === 'US' && (stockGroups ? groupQuoteState.quotes.some(quote => quote.session === 'premarket') : snapshot?.session === 'premarket');
    const quoteTime = stockGroups ? groupQuoteState.quotes.map(quote => quote.quoteTime ?? '').sort().slice(-1)[0] : snapshot?.quoteTime;
    const marketTitle = t({KR: 'stockAnalysis.mapKorea', US: 'stockAnalysis.mapUs', JP: 'stockAnalysis.mapJapan', TW: 'stockAnalysis.mapTaiwan', HK: 'stockAnalysis.mapHongKong', CN: 'stockAnalysis.mapChina'}[market]);
    const overviewTitle = stockGroups ? t('stockAnalysis.groups.all') : marketTitle;
    const OverviewIcon = stockGroups ? Folders : LayoutGrid;
    const selectionTitle = industrySector && selectedIndustry ? industryName(selectedIndustry)
        : selectedSector ? sectorName(selectedSector.name) : undefined;
    const title = selectionTitle ?? overviewTitle;

    const quoteDay = stockGroups
        ? groupQuoteState.quotes.map(quote => quote.date).sort().slice(-1)[0]
        : snapshot?.quoteDate ?? snapshot?.date;
    const quoteDateLabel = premarket
        ? quoteTime
            ? t('stockAnalysis.premarket.asOf', {date: formatPremarketQuoteDate(quoteTime, i18n.resolvedLanguage)})
            : t('stockAnalysis.premarket.unavailable')
        : quoteDay ? t(stockGroups ? 'stockAnalysis.mapQuoteDate' : 'stockAnalysis.sectorMapQuoteDate', {date: formatStockDate(quoteDay, i18n.resolvedLanguage)}) : undefined;
    const canCapture = visibleTiles.length > 0;
    useEffect(() => {
        if (!onCaptureChange || !canCapture) return;
        onCaptureChange(() => surface.current ? captureSectorMap(surface.current) : null);
        return () => onCaptureChange(null);
    }, [canCapture, onCaptureChange]);

    return <section className="stock-sector-map stock-market-colors" data-market={market} aria-label={title}>
        {mapSearchOpen && <StockMapSearchDialog stocks={searchableStocks} onClose={closeMapSearch} onSelect={symbol => {
            clearTimeout(previewTimer.current);
            setPreview(undefined);
            setMapSearchOpen(false);
            if (!visibleTiles.some(node => node.data.stock?.symbol === symbol)) {
                const tile = mapTiles.find(node => node.data.stock?.symbol === symbol);
                const industry = tile?.ancestors().find(node => node.data.industry)?.data.industry;
                const sector = industry?.sector ?? tile?.ancestors().find(node => node.data.sector)?.data.sector;
                if (sector) zoomToSector(sector, industry?.name);
            }
            surface.current?.focus({preventScroll: true});
            setLocatedStock(current => ({symbol, version: (current?.version ?? 0) + 1}));
        }}/>}
        <header className="stock-sector-map-heading">
            <div className="stock-sector-map-disclosure">
                <h1>
                    <OverviewIcon className="stock-sector-map-heading-icon" size={15} aria-hidden="true"/>
                    {overviewTitle}
                </h1>
                {!!koreaSummary?.reports.length && <QuarterReports reports={koreaSummary.reports}/>}
                <button type="button" className="stock-global-toggle stock-sector-map-index-toggle"
                    aria-label={t('stockAnalysis.marketIndices')}
                    aria-expanded={marketIndicesExpanded} aria-controls={marketIndicesId}
                    onClick={() => {
                        setMarketIndicesExpanded(!marketIndicesExpanded);
                        try {localStorage.setItem(MARKET_INDICES_COLLAPSED_STORAGE_KEY, String(marketIndicesExpanded));}
                        catch { /* Keep the current view preference. */ }
                    }}>
                    <ChevronDown className="stock-global-toggle-chevron" size={16} aria-hidden="true"/>
                </button>
                <div className="stock-sector-map-session">
                    <MarketOpenCountdown opening={nextRegularOpen} includePremarket={market === 'US'}/>
                    {market === 'US' && <><NewYorkClock/><UsMarketHoursHelp/></>}
                </div>
                {quoteDateLabel && <span className="stock-sector-map-dates">{quoteDateLabel}</span>}
            </div>
            <div className="stock-sector-map-controls">
                <StockRefreshInterval seconds={refreshSeconds} onChange={onRefreshChange}/>
                {onAttachMarketSummary && <StockChatAttachmentButton
                    label={t('stockAnalysis.community.attachMarketSummary')}
                    disabled={onAttachMarketSummary.disabled} capturing={onAttachMarketSummary.capturing} onClick={() => onAttachMarketSummary.capture()}/>}
            </div>
        </header>
        <div id={marketIndicesId} hidden={!marketIndicesExpanded}>
            <MarketIndexSummary key={market} market={market} indices={indices} koreaSummary={koreaSummary} onOpen={onOpen} onOpeningChange={setNextRegularOpen}/>
        </div>
        <div className="stock-sector-map-frame">
        {selectedSector && <header className="stock-sector-map-selection">
            <h2>
                <button type="button" className="stock-sector-map-back" data-tooltip-disabled=""
                    aria-label={stockGroups ? overviewTitle : t('stockAnalysis.sectorMap')} onClick={() => {
                        clearTimeout(previewTimer.current);
                        setPreview(undefined);
                        setSelectedScope(undefined);
                        setSelectedIndustry(undefined);
                    }}>
                    <ArrowLeft size={14} aria-hidden="true"/>
                    <span>{selectionTitle}</span>
                </button>
            </h2>
            {chartButton(selectedSector)}
        </header>}
        <div className="stock-sector-map-surface" ref={surface} tabIndex={-1} {...pointerPosition} onMouseMove={event => {pointerPosition.onMouseMove(event); trackSortModifier(event);}} onMouseLeave={() => {clearTimeout(previewTimer.current); setPreview(undefined);}}
             onKeyDown={event => {if (event.key === 'Escape' && preview) {event.stopPropagation(); setPreview(undefined);}}}
             aria-busy={stockGroups ? groupQuoteState.loading : !snapshot && !failed}>
            {stockGroups && groupQuoteState.loading && <StockLoadingIndicator title={title}/>}
            {stockGroups && groupQuoteState.failed && <div className="stock-sector-map-error" role="alert"><p>{t('stockAnalysis.mapError')}</p></div>}
            {!stockGroups && !snapshot && !failed && <StockLoadingIndicator title={title}/>}
            {!stockGroups && failed && !snapshot && <div className="stock-sector-map-error" role="alert">
                <p>{t('stockAnalysis.mapError')}</p>
                <button type="button" className="modal-action-cancel" onClick={() => {
                    setFailed(false);
                    setAttempt(value => value + 1);
                }}>{t('stockAnalysis.retry')}</button>
            </div>}
            <div className="stock-sector-map-tiles">
            {layout?.children?.map(node => {
                const sector = node.data.sector;
                if (!sector || node.y1 - node.y0 < 34) return null;
                return <div key={sector.name} className="stock-sector-map-group" style={{...tileStyle(node, width, height), height: SECTOR_HEADER_HEIGHT}}>
                    <button type="button" className="sector-zoom"
                            onMouseEnter={() => showPreview(sector, undefined, undefined, node.data.remainder)}
                            onFocus={() => showPreview(sector, undefined, undefined, node.data.remainder)}
                            onBlur={() => {clearTimeout(previewTimer.current); setPreview(undefined);}}
                            onClick={() => zoomToSector(sector)}>{sectorName(sector.name)}</button>
                    {chartButton(sector)}
                </div>;
            })}
            {layout?.descendants().filter(node => node.data.industry).map(node => {
                const industry = node.data.industry!;
                if (!mapHeaderHeight(node)) return null;
                return <button key={`${industry.sector.name}:${industry.name}`} type="button" className="stock-sector-map-industry"
                    style={{...tileStyle(node, width, height), height: INDUSTRY_HEADER_HEIGHT}}
                    aria-label={industryName(industry.name)} data-tooltip-disabled=""
                    onMouseEnter={() => showPreview(industry.sector, undefined, industry.name)}
                    onFocus={() => showPreview(industry.sector, undefined, industry.name)}
                    onBlur={() => {clearTimeout(previewTimer.current); setPreview(undefined);}}
                    onClick={() => zoomToSector(industry.sector, industry.name)}>
                    {industryName(industry.name)}
                </button>;
            })}
            {visibleTiles.map(node => {
                const {sector, stock} = node.data;
                const item = sector ?? stock;
                if (!item) return null;
                const tileWidth = node.x1 - node.x0;
                const tileHeight = node.y1 - node.y0;
                const label = market === 'US' && stock ? stock.symbol : item.name;
                const labelEm = Array.from(label).reduce((width, char) => width + (char.charCodeAt(0) < 128 ? 0.7 : 1), 1);
                const detail = changeText(item.change);
                const fontSize = Math.min(23, Math.max(10, Math.min(tileWidth / Math.max(7, labelEm), tileHeight / 3.5)));
                const industry = node.ancestors().find(parent => parent.data.industry)?.data.industry;
                const sectorGroup = node.ancestors().find(parent => parent.data.sector)?.data;
                const previewSector = sector ?? industry?.sector ?? selectedSector ?? node.parent?.data.sector;
                const key = stock ? `${previewSector?.name ?? ''}:${stock.symbol}` : item.name;
                const isLocatedTile = node === locatedTile;
                const showTilePreviewOnHover = () => {
                    if (previewSector) showPreview(previewSector, stock, industry?.name, sectorGroup?.remainder, isLocatedTile);
                };
                return <button key={key} type="button" className="stock-sector-map-tile" aria-label={`${item.name} · ${detail}`}
                            style={{...tileStyle(node, width, height), background: tileColor(item.change, market),
                                fontSize}}
                            onMouseEnter={showTilePreviewOnHover}
                            onMouseMove={isLocatedTile ? showTilePreviewOnHover : undefined}
                            onFocus={() => {if (previewSector) showPreview(previewSector, stock, industry?.name, sectorGroup?.remainder);}}
                            onBlur={() => {clearTimeout(previewTimer.current); setPreview(undefined);}}
                            onClick={() => {
                                if (sector) zoomToSector(sector);
                                else if (stock) {
                                    clearTimeout(previewTimer.current);
                                    setPreview(undefined);
                                    onOpen(stock);
                                }
                            }}>
                        {tileHeight >= 17 && (market === 'US' && stock
                            ? <strong data-ticker-width={tileWidth} data-preferred-size={fontSize}>{label}</strong>
                            : tileWidth >= 37 && <strong>{label}</strong>)}
                        {tileWidth >= 47 && tileHeight >= 34 && <span>{detail}</span>}
                    </button>;
            })}
            </div>
            {locatedStock && locatedTile && <div key={locatedStock.version} ref={locationMarker} aria-hidden="true"
                className="stock-sector-map-location-marker" style={tileStyle(locatedTile, width, height)}
                onAnimationEnd={() => setLocatedStock(undefined)}/>}
            {!locatedTile && previewContent && preview && <aside ref={previewPanel} className="stock-sector-map-preview-panel" style={{left: `var(--stock-preview-left, ${previewLeft}px)`, width: previewWidth}}
                aria-label={previewContent.name}>
                <SectorPreview sortByChange={sortByChange} premarket={premarket} customName={!!stockGroups || !!industrySector || !!preview.industryName || !!preview.remainder} sector={previewContent} focused={previewStock} market={market} day={historyDay}/>
            </aside>}
        </div>
        </div>
    </section>;
}
