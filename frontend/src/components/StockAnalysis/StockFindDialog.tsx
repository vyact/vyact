import {getTopmostModalOverlay} from '../common/ModalOverlay/modalStack';
import {matchesStock} from './stockDirectory';
import {useEffect, useId, useRef, useState, type RefObject} from 'react';
import {useTranslation} from 'react-i18next';
import {Folders, LayoutGrid} from 'lucide-react';
import type {MarketSector, StockSymbol} from '../../services/stockAnalysis';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import StockSearchResults from './StockSearchResults';

export default function StockFindDialog({surface, stocks, title, sectorSearch, onSelect, onOpen}: {
    surface: RefObject<HTMLElement | null>;
    stocks: StockSymbol[];
    title: string;
    sectorSearch?: {
        groups: boolean;
        sectors: MarketSector[];
        displayName: (name: string) => string;
        onSelect: (sector: MarketSector) => void;
    };
    onSelect: (stock: StockSymbol) => void;
    onOpen?: () => void;
}) {
    const {t} = useTranslation('main');
    const id = useId();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const searchTrigger = useRef<HTMLElement | null>(null);

    useEffect(() => {
        const openSearch = (event: KeyboardEvent) => {
            if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) ||
                event.altKey || event.shiftKey || (event.code !== 'KeyF' && event.key.toLowerCase() !== 'f') ||
                !surface.current?.getClientRects().length) return;
            const overlay = getTopmostModalOverlay();
            if (overlay && !overlay.contains(surface.current) && !overlay.querySelector('.stock-find-dialog')) return;
            event.preventDefault();
            if (overlay?.querySelector('.stock-find-dialog')) {
                overlay.querySelector<HTMLInputElement>('input[type="search"]')?.select();
                return;
            }
            searchTrigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
            onOpen?.();
            setOpen(true);
        };
        window.addEventListener('keydown', openSearch, true);
        return () => window.removeEventListener('keydown', openSearch, true);
    }, [surface, onOpen]);

    if (!open) return null;
    const onClose = () => {
        setOpen(false);
        setQuery('');
        searchTrigger.current?.focus({preventScroll: true});
    };
    const ScopeIcon = sectorSearch?.groups ? Folders : LayoutGrid;
    const term = query.trim().toLowerCase();
    const sectors = sectorSearch && term ? sectorSearch.sectors
        .filter(sector => sector.stocks.length)
        .map(sector => ({symbol: 'sector:' + sector.name, name: sectorSearch.displayName(sector.name), sector}))
        .filter(item => [item.name, item.sector.name].some(name => name.toLowerCase().includes(term))) : [];
    const results: (StockSymbol & {sector?: MarketSector})[] = [...sectors, ...stocks.filter(stock => matchesStock(stock, query))];

    return <ModalOverlay onClose={onClose} closeOnBackdrop captureEscape aria-labelledby={id}>
        <div className="stock-search-dialog stock-find-dialog">
            <header><h2 id={id}>{title}</h2><ModalCloseButton onClick={onClose}/></header>
            <StockSearchResults results={results} query={query} onQueryChange={setQuery}
                placeholder={sectorSearch && t(sectorSearch.groups ? 'stockAnalysis.mapFind.groupPlaceholder' : 'stockAnalysis.mapFind.placeholder')}
                groupHeading={index => {
                    if (!sectors.length) return;
                    if (index === 0) return t(sectorSearch?.groups ? 'stockAnalysis.mapFind.groups' : 'stockAnalysis.mapFind.sectors');
                    if (index === sectors.length) return t('stockAnalysis.mapFind.stocks');
                }}
                renderResult={item => item.sector ? <>
                    <ScopeIcon size={14} aria-hidden="true"/><strong>{item.name}</strong>
                    <span>{t('stockAnalysis.mapFind.count', {count: item.sector.stockCount ?? item.sector.stocks.length})}</span>
                </> : <><strong>{item.name}</strong><span>{item.symbol}</span></>}
                onSelect={item => {
                    onClose();
                    if (item.sector) sectorSearch?.onSelect(item.sector);
                    else onSelect(item);
                }} emptyMessage={t('stockAnalysis.groups.noResults')}/>
        </div>
    </ModalOverlay>;
}
