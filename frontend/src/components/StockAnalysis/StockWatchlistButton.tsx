import {Star} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {StockMarket} from '../../services/stockAnalysis';
import type useStockWatchlist from './useStockWatchlist';
import './StockWatchlist.css';

export type WatchlistActions = Pick<ReturnType<typeof useStockWatchlist>, 'contains' | 'toggle'>;

export default function StockWatchlistButton({watchlist, market, symbol, name}: {
    watchlist: WatchlistActions; market: StockMarket; symbol: string; name: string;
}) {
    const {t} = useTranslation('main');
    const selected = watchlist.contains(market, symbol);
    const label = t(selected ? 'stockAnalysis.removeFromRadar' : 'stockAnalysis.addToRadar', {name});
    return <button type="button" className="stock-watchlist-star" aria-pressed={selected}
        aria-label={label} onClick={event => {
            event.stopPropagation();
            watchlist.toggle(market, symbol);
        }}>
        <Star size={15} strokeWidth={1.5} aria-hidden="true"/>
    </button>;
}
