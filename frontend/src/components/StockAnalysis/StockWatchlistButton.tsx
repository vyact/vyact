import {InstrumentMemoButton} from './InstrumentMemo';
import {useState} from 'react';
import {Ellipsis, Star, Trash2} from 'lucide-react';
import ActionMenu from '../common/ActionMenu/ActionMenu';
import {useTranslation} from 'react-i18next';
import type {StockMarket} from '../../services/stockAnalysis';
import type useStockWatchlist from './useStockWatchlist';
import './StockWatchlist.css';

export type WatchlistActions = Pick<ReturnType<typeof useStockWatchlist>, 'contains' | 'toggle'>;

export default function StockWatchlistButton({watchlist, market, symbol, name, onRemoveFromGroup}: {
    watchlist: WatchlistActions; market: StockMarket; symbol: string; name: string;
    onRemoveFromGroup?: () => void;
}) {
    const {t} = useTranslation('main');
    const selected = watchlist.contains(market, symbol);
    const label = t(selected ? 'stockAnalysis.removeFromRadar' : 'stockAnalysis.addToRadar', {name});
    const toggle = () => watchlist.toggle(market, symbol);
    return <div className="stock-actions">
        <InstrumentMemoButton market={market} symbol={symbol} name={name}/>
        {onRemoveFromGroup
            ? <GroupMemberMenu name={name} selected={selected} label={label} toggle={toggle} remove={onRemoveFromGroup}/>
            : <button type="button" className="stock-watchlist-star" aria-pressed={selected}
                aria-label={label} onClick={event => {
                    event.stopPropagation();
                    toggle();
                }}>
                <Star size={15} strokeWidth={1.5} aria-hidden="true"/>
            </button>}
    </div>;
}

function GroupMemberMenu({name, selected, label, toggle, remove}: {
    name: string; selected: boolean; label: string; toggle: () => void; remove: () => void;
}) {
    const {t} = useTranslation(['main', 'common']);
    const [open, setOpen] = useState(false);
    const run = (action: () => void) => {
        setOpen(false);
        action();
    };
    return <ActionMenu isOpen={open} onOpenChange={setOpen} trigger={<Ellipsis size={16} aria-hidden="true"/>}
        ariaLabel={`${name} ${t('common:more')}`} triggerClassName="stock-group-more" menuClassName="hist-menu-popup">
        <button type="button" className="hist-menu-item" aria-label={label} onClick={() => run(toggle)}>
            <Star size={15} fill={selected ? 'var(--warn)' : 'none'} aria-hidden="true"/>
            {t(selected ? 'stockAnalysis.groups.removeFavorite' : 'stockAnalysis.groups.addFavorite')}
        </button>
        <button type="button" className="hist-menu-item danger" onClick={() => run(remove)}>
            <Trash2 size={15} aria-hidden="true"/>{t('stockAnalysis.groups.removeStock')}
        </button>
    </ActionMenu>;
}
