import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {StockSymbol} from '../../services/stockAnalysis';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import StockSearchResults from './StockSearchResults';
import {matchesStock} from './stockDirectory';

export default function SectorMembers({id, name, directory, onOpen}: {
    id: number; name: string; directory: StockSymbol[]; onOpen: (stock: StockSymbol) => void;
}) {
    const {t} = useTranslation('main');
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const members = directory.filter(stock => stock.sectorId === id);
    if (!members.length) return null;
    const label = t('stockAnalysis.symbols');
    return <>
        <button type="button" className="modal-action-cancel" onClick={() => {setQuery(''); setOpen(true);}}>
            {label} {members.length}
        </button>
        {open && <ModalOverlay onClose={() => setOpen(false)} closeOnBackdrop captureEscape>
            <div className="stock-search-dialog" role="dialog" aria-modal="true" aria-label={name}>
                <header><h2>{name} · {label} {members.length}</h2><ModalCloseButton onClick={() => setOpen(false)}/></header>
                <StockSearchResults results={members.filter(stock => matchesStock(stock, query))}
                    query={query} onQueryChange={setQuery} onSelect={onOpen} emptyMessage={t('stockAnalysis.radarNoResults')}/>
            </div>
        </ModalOverlay>}
    </>;
}
