import {getTopmostModalOverlay} from '../common/ModalOverlay/modalStack';
import {matchesStock} from './stockDirectory';
import {useEffect, useId, useRef, useState, type RefObject} from 'react';
import {useTranslation} from 'react-i18next';
import type {StockSymbol} from '../../services/stockAnalysis';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import StockSearchResults from './StockSearchResults';

export default function StockFindDialog({surface, stocks, title, onSelect, onOpen}: {
    surface: RefObject<HTMLElement | null>;
    stocks: StockSymbol[];
    title: string;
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
    const results = stocks.filter(stock => matchesStock(stock, query));

    return <ModalOverlay onClose={onClose} closeOnBackdrop captureEscape aria-labelledby={id}>
        <div className="stock-search-dialog stock-find-dialog">
            <header><h2 id={id}>{title}</h2><ModalCloseButton onClick={onClose}/></header>
            <StockSearchResults results={results} query={query} onQueryChange={setQuery}
                onSelect={stock => {onClose(); onSelect(stock);}} emptyMessage={t('stockAnalysis.groups.noResults')}/>
        </div>
    </ModalOverlay>;
}
