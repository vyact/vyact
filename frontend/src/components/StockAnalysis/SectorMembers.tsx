import useSectorMembers from './useSectorMembers';
import {sectorMemberStocks} from './sectorRankingData';
import SectorButton from './SectorButton';
import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {StockSymbol} from '../../services/stockAnalysis';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import StockSearchResults from './StockSearchResults';
import {matchesStock} from './stockDirectory';

export default function SectorMembers({id, name, directory, loading, onOpen}: {
    id: number; name: string; directory: StockSymbol[]; loading: boolean; onOpen: (stock: StockSymbol) => void;
}) {
    const {t, i18n} = useTranslation('main');
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const {result, retry} = useSectorMembers(id, 1);
    const members = sectorMemberStocks(result?.trendItems ?? [], directory, id, name, i18n.resolvedLanguage ?? i18n.language);
    const pending = !members.length && (loading || result === undefined);
    const label = t('stockAnalysis.symbols');
    return <>
        <SectorButton label={label} count={members.length} onClick={() => {setQuery(''); setOpen(true);}}/>
        {open && <ModalOverlay onClose={() => setOpen(false)} closeOnBackdrop captureEscape>
            <div className="stock-search-dialog" role="dialog" aria-modal="true" aria-label={name}>
                <header><h2>{name} · {label} {members.length || null}</h2><ModalCloseButton onClick={() => setOpen(false)}/></header>
                {result === null && !members.length && !pending ? <div role="alert">
                    {t('stockAnalysis.connection.failed')}
                    <button type="button" className="modal-action-cancel" onClick={retry}>{t('stockAnalysis.retry')}</button>
                </div> : <StockSearchResults results={members.filter(stock => matchesStock(stock, query))}
                    query={query} onQueryChange={setQuery} onSelect={onOpen} emptyMessage={t(pending ? 'stockAnalysis.loading' : 'stockAnalysis.radarNoResults')}/>}
            </div>
        </ModalOverlay>}
    </>;
}
