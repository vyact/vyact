import HelpIcon from '../common/HelpIcon';
import {Tooltip} from '../common/Tooltip/Tooltip';
import {useId, useState} from 'react';
import {useTranslation} from 'react-i18next';
import type {Journal} from './TradeJournal';
import {directCosts, type JournalFees, type TradeLeg} from './useTradeJournal';

export function JournalFeeForm({fees}: {fees: Journal['fees']}) {
    const {t} = useTranslation('main');
    const tr = (key: string) => t('stockAnalysis.journal.' + key);
    const id = useId();
    const [draft, setDraft] = useState<Partial<Record<keyof JournalFees, string>>>({});
    const rates = fees.rates;
    if (!rates) return null;
    const fields = ['buy', 'sell', 'tax'] as const;
    const value = (key: keyof JournalFees) => draft[key] ?? String(rates[key]);
    const dirty = fields.some(key => value(key) !== '' && Number(value(key)) !== rates[key]);
    const invalid = Number(value('sell')) + Number(value('tax')) >= 100;
    return <form className="journal-fees" onSubmit={event => {
        event.preventDefault();
        if (!invalid && dirty) void fees.update({buy: +value('buy'), sell: +value('sell'), tax: +value('tax')});
    }}>
        {fields.map(key => <div className="journal-fee" key={key}>
            <div>
                <Tooltip multiline size="medium" placement="left" content={<span className="rich-tooltip-content">
                    <strong className="rich-tooltip-title">{tr(key + 'Fee')}</strong>
                    <span className="rich-tooltip-callout">
                        {t('stockAnalysis.history.' + (key === 'buy' ? 'buyAmount' : 'sellAmount'))} × {tr(key + 'Fee')} (%)
                    </span>
                    <span className="rich-tooltip-description">{tr(key + 'FeeHelp')}</span>
                </span>}>
                    <HelpIcon aria-label={tr(key + 'Fee')}/>
                </Tooltip>
                <label htmlFor={id + key}>{tr(key + 'Fee')}</label>
            </div>
            <span><input id={id + key} type="number" inputMode="decimal" required min="0" max="99.99999999" step="any" value={value(key)}
                disabled={fees.saving}
                onKeyDown={event => {
                    if (event.key === '-') event.preventDefault();
                }}
                onPaste={event => {
                    if (event.clipboardData.getData('text').includes('-')) event.preventDefault();
                }}
                onChange={({currentTarget}) => {
                    if (!currentTarget.validity.rangeUnderflow) setDraft({...draft, [key]: currentTarget.value});
                }}/>%</span>
        </div>)}
        <button className="journal-add" disabled={!dirty || invalid || fees.saving}>{t('common:save')}</button>
        {invalid && <small role="alert">{tr('invalidFees')}</small>}
    </form>;
}

export function DirectResults({buy, sales, rates, money}: {
    buy: TradeLeg; sales: TradeLeg[]; rates: JournalFees; money: Intl.NumberFormat;
}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t('stockAnalysis.journal.' + key);
    const {remaining, charges, realized, breakEven} = directCosts(buy, sales, rates);
    return <div className="journal-results">
        <span>{tr('remaining')} <b>{remaining.toLocaleString(i18n.language, {maximumFractionDigits: 8})}</b></span>
        <span>{tr('charges')} <b>{money.format(charges)}</b></span>
        {breakEven !== null && <span>{tr('breakEven')} <b>{money.format(breakEven)}</b></span>}
        {!!sales.length && <span>{tr('realized')} <b data-direction={realized >= 0 ? 'up' : 'down'}>{money.format(realized)}</b></span>}
    </div>;
}
