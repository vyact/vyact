import {useMemo, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {TradeAmount, RuleEditor} from './TradeFormFields';
import TradePriceViews from './TradePriceViews';
import {stockWatchlistKey} from '../../utils/stockSymbols';
import StockContextDateInput from './StockContextDateInput';
import CustomSelect from '../CustomSelect/CustomSelect';
import {localTradeDay, validSellRule, buys, type Conditions, type Instrument, type Position} from '../../services/manualTrade';

export default function ManualTradeForm({favorites, initial, instruments, positions, editing, onApply, onReset}: {
    favorites: string[]; initial: Conditions; instruments: Instrument[]; positions: Position[]; editing?: Instrument;
    onApply: (instrument: Instrument, conditions: Conditions) => void; onReset: () => void;
}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.trade.${key}`);
    const [form, setForm] = useState(initial);
    const [id, setId] = useState('');
    const blockedIds = useMemo(() => new Set(positions
        .filter(row => row.status === 'REGISTER' || row.status === 'RUNNING')
        .map(row => row.stocksId)), [positions]);
    const stock = editing ?? instruments.find(item => String(item.id) === id && !blockedIds.has(item.id));
    const options = useMemo(() => instruments.map(item => ({value: String(item.id), disabled: blockedIds.has(item.id),
        label: (i18n.resolvedLanguage === 'ko' ? item.name : item.nameEn || item.name) + ' · ' + item.stocksNo,
    })), [instruments, blockedIds, i18n.resolvedLanguage]);
    const [favoritesOnly, setFavoritesOnly] = useState(false);
    const favoriteOptions = useMemo(() => {
        const byKey = new Map(instruments.map((item, index) => [stockWatchlistKey('KR', item.stocksNo), options[index]]));
        return favorites.flatMap(key => byKey.get(key) ?? []);
    }, [favorites, instruments, options]);
    const [today] = useState(() => localTradeDay());
    const valid = stock && form.buyDate && (!form.sellDate || form.sellDate >= form.buyDate) && form.budget > 0 && Number.isSafeInteger(form.budget) && form.buyConditions.length && (form.sellDate || form.sellConditions.length)
        && form.sellConditions.every(validSellRule)
        && form.buyConditions.every(rule => !buys.slice(2).includes(rule.type) || rule.subValue1);
    return <form className="trade-card trade-form" onSubmit={event => {
        event.preventDefault();
        if (stock && valid) onApply(stock, form);
    }}>
        <div className="trade-line trade-fields">
            <div className="trade-instrument">
                {stock && <TradePriceViews row={{stocksNo: stock.stocksNo, stocksName: stock.name, stocksNameEn: stock.nameEn}}
                    buyDay={form.buyDate} sellDay={form.sellDate || undefined}/>}
                {editing ? <strong>{editing.name} · {editing.stocksNo}</strong> :
                    <CustomSelect portal searchable optionsPageSize={60} options={favoritesOnly ? favoriteOptions : options}
                        value={stock ? id : ''} onChange={setId} renderTriggerLabel={label => stock ? options.find(item => item.value === id)?.label ?? label : label}
                        header={<div className="stock-watchlist-switch trade-stock-tabs" role="group" aria-label={t('stockAnalysis.listView')}>
                            <button type="button" aria-pressed={!favoritesOnly} onMouseDown={event => event.preventDefault()}
                                onClick={() => setFavoritesOnly(false)}>{t('stockAnalysis.allStocks')}</button>
                            <button type="button" aria-pressed={favoritesOnly} onMouseDown={event => event.preventDefault()}
                                onClick={() => setFavoritesOnly(true)}>{t('stockAnalysis.watchlist')}
                                <span className="stock-watchlist-count">{favoriteOptions.length}</span>
                            </button>
                        </div>}
                        placeholder={tr('search')} searchPlaceholder={tr('search')} ariaLabel={tr('search')}/>}
            </div>
            {(['buyDate', 'sellDate'] as const).map(field => {
                const label = tr(field === 'buyDate' ? 'buyDay' : 'sellDay');
                return <div key={field} className="trade-date" data-field={field}>{label}
                    <StockContextDateInput label={label} value={form[field]} today={today}
                        min={field === 'sellDate' ? form.buyDate || undefined : undefined} disabled={false}
                        onChange={value => setForm({...form, [field]: value})}/>
                </div>;
            })}
            <TradeAmount label={tr('budget')} budget={form.budget} onChange={budget => setForm({...form, budget})}/>
        </div>
        <div className="trade-columns">
            <RuleEditor buy rules={form.buyConditions} onChange={buyConditions => setForm({...form, buyConditions})}/>
            <RuleEditor buy={false} rules={form.sellConditions} onChange={sellConditions => setForm({...form, sellConditions})}/>
        </div>
        <div className="trade-line trade-submit">
            <button type="button" className="modal-action-cancel" onClick={onReset}>{t('common:cancel')}</button>
            <button type="submit" className="modal-action-submit" disabled={!valid}>{editing ? t('common:edit') : tr('add')}</button>
        </div>
    </form>;
}
