import {useId, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {StockSymbol} from '../../services/stockAnalysis';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import StockSearchResults from './StockSearchResults';

export default function StockMapSearchDialog({stocks, onSelect, onClose}: {
    stocks: StockSymbol[];
    onSelect: (symbol: string) => void;
    onClose: () => void;
}) {
    const {t} = useTranslation('main');
    const id = useId();
    const [query, setQuery] = useState('');
    const search = query.trim().toLocaleLowerCase();
    const results = stocks.filter(stock => `${stock.symbol} ${stock.name}`.toLocaleLowerCase().includes(search));

    return <ModalOverlay onClose={onClose} closeOnBackdrop captureEscape aria-labelledby={id}>
        <div className="stock-search-dialog stock-map-search-dialog">
            <header><h2 id={id}>{t('stockAnalysis.mapSearch')}</h2><ModalCloseButton onClick={onClose}/></header>
            <StockSearchResults results={results} query={query} onQueryChange={setQuery}
                onSelect={stock => onSelect(stock.symbol)} emptyMessage={t('stockAnalysis.groups.noResults')}/>
        </div>
    </ModalOverlay>;
}
