import {useState} from 'react';
import {useTranslation} from 'react-i18next';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import {stockGroupNameKey, type StockGroup} from './useStockGroups';
import type {StockListShare} from './stockListSharing';
import './StockGroups.css';

export default function StockListShareDialog({share, groups, ready, onClose, onApply}: {
    share: StockListShare;
    groups: StockGroup[];
    ready: boolean;
    onClose: () => void;
    onApply: (overwrite: ReadonlySet<string>) => boolean;
}) {
    const {t} = useTranslation(['main', 'common']);
    const tr = (key: string) => t(`stockAnalysis.shareLists.${key}`);
    const [overwrite, setOverwrite] = useState<ReadonlySet<string>>(new Set());
    const [limitReached, setLimitReached] = useState(false);
    const existingNames = new Set(groups.filter(group => group.market === share.market).map(group => stockGroupNameKey(group.name)));

    return <ModalOverlay onClose={onClose} closeOnBackdrop captureEscape aria-labelledby="stock-list-share-title">
        <form className="stock-group-dialog" onSubmit={event => {
            event.preventDefault();
            if (ready && !onApply(overwrite)) setLimitReached(true);
        }}>
            <header>
                <div className="stock-group-dialog-title">
                    <h2 id="stock-list-share-title">{share.favorites.length && share.groups.length ? tr('title') : t(share.favorites.length ? 'stockAnalysis.watchlist' : 'stockAnalysis.groups.tab')}</h2>
                    <small>{t(`stockAnalysis.${share.market}`)}</small>
                </div>
                <ModalCloseButton onClick={onClose}/>
            </header>
            <div className="stock-list-share-preview">
                {share.favorites.length > 0 && <section>
                    <h3>{t('stockAnalysis.watchlist')}</h3>
                    <ul className="stock-list-share-symbols">{share.favorites.map(symbol => <li key={symbol}>{symbol}</li>)}</ul>
                </section>}
                {share.groups.length > 0 && <section>
                    <h3>{t('stockAnalysis.groups.tab')}</h3>
                    {share.groups.map(group => {
                        const name = stockGroupNameKey(group.name);
                        return <fieldset key={name}>
                            <legend>{group.name}</legend>
                            <ul className="stock-list-share-symbols">{group.symbols.map(symbol => <li key={symbol}>{symbol}</li>)}</ul>
                            {existingNames.has(name) && <>
                                <p>{tr('conflict')}</p>
                                <div className="stock-list-share-options">
                                    <label><input type="radio" name={`conflict-${name}`} checked={!overwrite.has(name)}
                                        onChange={() => setOverwrite(current => new Set([...current].filter(key => key !== name)))}/>{tr('skip')}</label>
                                    <label><input type="radio" name={`conflict-${name}`} checked={overwrite.has(name)}
                                        onChange={() => setOverwrite(current => new Set([...current, name]))}/>{tr('overwrite')}</label>
                                </div>
                            </>}
                        </fieldset>;
                    })}
                </section>}
            </div>
            {limitReached && <p role="alert">{tr('limit')}</p>}
            <footer>
                <button type="button" className="modal-action-cancel" onClick={onClose}>{t('common:cancel')}</button>
                <button type="submit" className="modal-action-submit" disabled={!ready}>{tr('apply')}</button>
            </footer>
        </form>
    </ModalOverlay>;
}
