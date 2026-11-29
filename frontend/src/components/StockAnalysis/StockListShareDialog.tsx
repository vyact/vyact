import {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ChevronDown, Languages, LoaderCircle} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {SUPPORTED_LANGUAGES} from '../../i18n/languages';
import CustomSelect from '../CustomSelect/CustomSelect';
import {toast} from '../common/ToastNotifications/ToastNotifications';
import {translateSharedGroupNames} from './translateSharedGroupNames';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import {stockGroupNameKey, type StockGroup} from './useStockGroups';
import type {StockListShare} from './stockListSharing';
import {stockAnalysis, type StockSymbol} from '../../services/stockAnalysis';
import {stockSnapshotCache} from '../../services/stockSnapshotCache';
import StockMarketFlag from './StockMarketFlag';
import {withMarketIndices} from './stockDirectory';
import './StockGroups.css';

export default function StockListShareDialog({share, directory, groups, ready, onClose, onApply}: {
    share: StockListShare;
    directory?: StockSymbol[];
    groups: StockGroup[];
    ready: boolean;
    onClose: () => void;
    onApply: (overwrite: ReadonlySet<string>) => boolean;
}) {
    const {t, i18n} = useTranslation(['main', 'common']);
    const language = i18n.resolvedLanguage ?? i18n.language;
    const [lookup, setLookup] = useState<{language: string; symbols: StockSymbol[]}>();
    const market = share.market;
    const cachedDirectory = useMemo(() => directory ?? stockSnapshotCache.readSymbols(market, language), [directory, market, language]);
    useEffect(() => {
        if (cachedDirectory) return;
        const controller = new AbortController();
        void stockAnalysis.symbols(market, controller.signal, language).then(symbols => {
            if (!controller.signal.aborted) setLookup({language, symbols});
        }).catch(() => { /* Keep the shared codes visible when names are unavailable. */ });
        return () => controller.abort();
    }, [cachedDirectory, market, language]);
    const names = useMemo(() => new Map(withMarketIndices(market, cachedDirectory ?? (lookup?.language === language ? lookup.symbols : []),
        key => t(`stockAnalysis.${key}`)).map(({symbol, name}) => [symbol, name])), [market, cachedDirectory, lookup, language, t]);
    const renderStocks = (symbols: string[]) => <ul className="stock-list-share-symbols">
        {symbols.map(symbol => <li key={symbol}>
            <strong>{symbol}</strong>
            {names.has(symbol) && <span>{names.get(symbol)}</span>}
        </li>)}
    </ul>;
    const tr = (key: string) => t(`stockAnalysis.shareLists.${key}`);
    const languageNames = useMemo(() => new Intl.DisplayNames([language], {type: 'language'}), [language]);
    const titleRef = useRef<HTMLHeadingElement>(null);
    useLayoutEffect(() => {
        const previousFocus = document.activeElement;
        titleRef.current?.focus({preventScroll: true});
        return () => {
            if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus({preventScroll: true});
        };
    }, []);
    const [translatedNames, setTranslatedNames] = useState<string[]>();
    const translationCache = useRef(new Map<string, string[]>());
    const translationRequest = useRef<AbortController | null>(null);
    const [translating, setTranslating] = useState(false);
    useEffect(() => () => translationRequest.current?.abort(), []);
    const translateNames = async (target: string) => {
        if (target === 'original') {
            setTranslatedNames(undefined);
            return;
        }
        const cached = translationCache.current.get(target);
        if (cached) {
            setTranslatedNames(cached);
            return;
        }
        const controller = new AbortController();
        translationRequest.current = controller;
        setTranslating(true);
        try {
            const translated = await translateSharedGroupNames(share.groups.map(({name}) => name), target, controller.signal);
            if (controller.signal.aborted) return;
            translationCache.current.set(target, translated);
            setTranslatedNames(translated);
        } catch {
            if (!controller.signal.aborted) toast.error(tr('translateFailed'));
        } finally {
            if (!controller.signal.aborted) setTranslating(false);
        }
    };
    const [overwrite, setOverwrite] = useState(false);
    const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});
    const [limitReached, setLimitReached] = useState(false);
    const existingNames = new Set(groups.filter(group => group.market === market).map(group => stockGroupNameKey(group.name)));
    const conflicts = share.groups.map(group => stockGroupNameKey(group.name)).filter(name => existingNames.has(name));

    return <ModalOverlay onClose={onClose} closeOnBackdrop aria-labelledby="stock-list-share-title">
        <form className="stock-group-dialog stock-list-share-dialog" onSubmit={event => {
            event.preventDefault();
            if (ready && !onApply(new Set(overwrite ? conflicts : []))) setLimitReached(true);
        }}>
            <header>
                <div className="stock-group-dialog-title">
                    <h2 ref={titleRef} tabIndex={-1} id="stock-list-share-title" className="stock-list-share-title">
                        <StockMarketFlag market={market}/>
                        <span className="stock-list-share-market-label">{t(`stockAnalysis.${market}`)}</span>
                        {share.favorites.length && share.groups.length ? tr('title') : t(share.favorites.length ? 'stockAnalysis.watchlist' : 'stockAnalysis.groups.tab')}
                    </h2>
                </div>
                <div className="stock-list-share-header-actions">
                    {share.groups.length > 0 && <CustomSelect
                        className={`stock-list-share-language-select${translating ? ' is-translating' : ''}`}
                        dropdownClassName="stock-list-share-language-dropdown"
                        alignRight value="" disabled={translating} ariaLabel={tr('translateGroups')}
                        options={[
                            ...(translatedNames ? [{value: 'original', label: tr('originalNames')}] : []),
                            ...SUPPORTED_LANGUAGES.map(({value, label}) => ({value, label: languageNames.of(value) ?? label})),
                        ]}
                        renderTrigger={() => translating ? <LoaderCircle size={16} aria-hidden="true"/> : <Languages size={16} aria-hidden="true"/>}
                        onChange={target => void translateNames(target)}/>}
                    <ModalCloseButton className="stock-list-share-close" onClick={onClose}/>
                </div>
            </header>
            <div className="stock-list-share-preview" data-has-groups={share.groups.length > 0}>
                {share.favorites.length > 0 && <section>
                    {share.groups.length > 0 && <h3>{t('stockAnalysis.watchlist')}</h3>}
                    {renderStocks(share.favorites)}
                </section>}
                {share.groups.length > 0 && <section>
                    {share.favorites.length > 0 && <h3>{t('stockAnalysis.groups.tab')}</h3>}
                    {share.groups.map((group, index) => {
                        const name = stockGroupNameKey(group.name);
                        const expanded = expandedGroups[name] === true;
                        const membersId = `stock-list-share-members-${index}`;
                        return <div className="stock-list-share-group" key={name}>
                            <button type="button" className="stock-group-toggle" aria-expanded={expanded} aria-controls={membersId}
                                onClick={() => setExpandedGroups(current => ({...current, [name]: !expanded}))}>
                                <ChevronDown size={14} aria-hidden="true"/><span title={translatedNames ? group.name : undefined}>{translatedNames?.[index] ?? group.name}</span>
                            </button>
                            <div id={membersId} className="stock-group-members-collapse" data-expanded={expanded}
                                inert={!expanded} aria-hidden={!expanded}>
                                <div className="stock-group-members-clip">{renderStocks(group.symbols)}</div>
                            </div>
                        </div>;
                    })}
                </section>}
            </div>
            {limitReached && <p role="alert">{tr('limit')}</p>}
            <footer className="stock-list-share-footer">
                {conflicts.length > 0 && <label className="stock-list-share-overwrite">
                    <input type="checkbox" className="common-checkbox" checked={overwrite} onChange={event => setOverwrite(event.target.checked)}/>
                    {tr('overwriteAll')}
                </label>}
                <button type="button" className="modal-action-cancel" onClick={onClose}>{t('common:cancel')}</button>
                <button type="submit" className="modal-action-submit" disabled={!ready}>{tr('apply')}</button>
            </footer>
        </form>
    </ModalOverlay>;
}
