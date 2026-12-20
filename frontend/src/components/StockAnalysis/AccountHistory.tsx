import {useEffect, useState} from 'react';
import {balance, localTradeDay} from '../../services/manualTrade';
import {stockRequest} from '../../services/vyvowStock';
import {TradeAmountButtons} from './TradeFormFields';
import DateInput from '../common/DateInput/DateInput';
import CustomSelect from '../CustomSelect/CustomSelect';
import type {Account} from './brokerages';
import StockLoadingIndicator from './StockLoadingIndicator';
import {useTradeLabels} from './useTradeLabels';

import './ManualTransactions.css';
import './AccountHistory.css';

type Entry = {id?: number; createdAt: string; depositAmount: number; withdrawalAmount: number; memo: string};

export default function AccountHistory({account, refresh}: {account: Account; refresh: () => void}) {
    const {tr, t, format, profit} = useTradeLabels();
    const [filters, setFilters] = useState({detailType: 'ALL', startDate: '', endDate: ''});
    const [query, setQuery] = useState(filters);
    const [entries, setEntries] = useState<Entry[]>();
    const [edit, setEdit] = useState<Entry>();
    const [error, setError] = useState(false);
    const [saving, setSaving] = useState(false);
    useEffect(() => {
        const controller = new AbortController();
        stockRequest<Entry[]>('stock/accounts/history', 'POST', controller.signal, {
            brokerageApiId: account.id, detailType: query.detailType, startDate: query.startDate || null, endDate: query.endDate || null,
        }).then(data => {
            if (!controller.signal.aborted) setEntries(data);
        }).catch(() => {if (!controller.signal.aborted) setError(true);});
        return () => controller.abort();
    }, [account.id, query]);

    function reload(next: typeof filters) {
        setError(false);
        setEntries(undefined);
        setQuery({...next});
    }
    const amountsEditable = !edit?.id || account.type !== 'LS';
    async function save(entry: Entry) {
        setSaving(true);
        try {
            await stockRequest('stock/accounts/entry', 'POST', new AbortController().signal, {
                ...(entry.id ? {id: entry.id} : {brokerageApiId: account.id, createdAt: entry.createdAt}),
                ...(amountsEditable && {depositAmount: entry.depositAmount, withdrawalAmount: entry.withdrawalAmount}),
                memo: entry.memo.trim(),
            });
            setEdit(undefined);
            reload(query);
            refresh();
        } catch {
            setError(true);
        } finally {
            setSaving(false);
        }
    }
    const deposits = entries?.reduce((sum, row) => sum + row.depositAmount, 0) ?? 0;
    const withdrawals = entries?.reduce((sum, row) => sum + row.withdrawalAmount, 0) ?? 0;
    const net = deposits - withdrawals;
    const total = balance(account).total;
    const days = entries?.length ? Math.abs(Date.parse(entries[0].createdAt) - Date.parse(entries[entries.length - 1].createdAt)) / 86400000 : 0;
    return <div className="trade-stack trade-scroll account-history">
        <form className="tx-filters history-filters" inert={!!edit} onSubmit={event => {event.preventDefault(); reload(filters);}}>
            <CustomSelect portal ariaLabel={tr('history')} value={filters.detailType}
                options={['ALL', 'DEPOSIT', 'WITHDRAW'].map(value => ({value, label: tr(value)}))}
                onChange={detailType => setFilters({...filters, detailType})}/>
            <DateInput label={tr('startDate')} value={filters.startDate}
                max={filters.endDate || undefined} onChange={startDate => setFilters({...filters, startDate})}/>
            <span aria-hidden="true">–</span>
            <DateInput label={tr('endDate')} value={filters.endDate}
                min={filters.startDate || undefined} onChange={endDate => setFilters({...filters, endDate})}/>
            <button className="modal-action-cancel">{t('stockAnalysis.trends.search')}</button>
            <button type="button" className="modal-action-submit" onClick={() => setEdit({
                createdAt: localTradeDay(), depositAmount: 0, withdrawalAmount: 0, memo: '',
            })}>{tr('addEntry')}</button>
        </form>
        {error && <p role="alert">{t('stockAnalysis.connection.failed')}</p>}
        {!entries && !error && <StockLoadingIndicator title={tr('history')} iconOnly/>}
        {entries && <div className="trade-card history-summary">
            <div><small>{tr('daysCount')}</small><b>{format(days)}</b></div>
            <div><small>{tr('DEPOSIT')}</small><b data-direction="down">{format(deposits)}</b></div>
            <div><small>{tr('WITHDRAW')}</small><b data-direction="up">{format(withdrawals)}</b></div>
            <div><small>{tr('netDeposit')}</small><b>{format(net)}</b></div>
            <div><small>{tr('total')}</small><b>{format(total)}</b></div>
            <div><small>{tr('profit')}</small>{profit(total - net, net)}</div>
        </div>}
        {edit && <form className="trade-form trade-card" inert={saving} onSubmit={event => {event.preventDefault(); void save(edit);}}>
            <div className="trade-columns">
                <label>{tr('entryDate')}<input type="date" required disabled={!!edit.id} value={edit.createdAt}
                    onChange={event => setEdit({...edit, createdAt: event.target.value})}/></label>
                {(['depositAmount', 'withdrawalAmount'] as const).map(key => {
                    const label = tr(key === 'depositAmount' ? 'DEPOSIT' : 'WITHDRAW');
                    const updateAmount = (amount: number) => setEdit({...edit, [key]: amount});
                    return <div className="trade-line trade-fields" key={key} role="group" aria-label={label}>
                        <label>{label}
                            <input type="number" min="0" required disabled={!amountsEditable} value={Number.isNaN(edit[key]) ? '' : edit[key]}
                                onChange={event => updateAmount(event.target.valueAsNumber)}/>
                        </label>
                        {amountsEditable && <TradeAmountButtons budget={edit[key] || 0} disabled={saving} onChange={updateAmount}/>}
                    </div>;
                })}
                <label>{tr('memo_btn')}<input value={edit.memo} onChange={event => setEdit({...edit, memo: event.target.value})}/></label>
            </div>
            <div className="trade-line trade-submit"><button type="button" className="modal-action-cancel" onClick={() => setEdit(undefined)}>{t('common:cancel')}</button>
                <button className="modal-action-submit">{t('common:save')}</button></div>
        </form>}
        {!edit && entries && (entries.length ? <div className="tx-table history-table">
            <table aria-label={tr('history')}>
                <thead><tr>
                    <th>{tr('transactionId')}</th><th>{tr('entryDate')}</th>
                    <th className="history-amount">{tr('DEPOSIT')}</th><th className="history-amount">{tr('WITHDRAW')}</th>
                    <th className="history-memo">{tr('memo_btn')}</th><th aria-label={t('common:edit')}/>
                </tr></thead>
                <tbody>{entries.map(row => <tr key={row.id}>
                    <td>{row.id}</td><td>{row.createdAt}</td>
                    <td className="history-amount" data-direction={row.depositAmount ? 'down' : undefined}>{format(row.depositAmount)}</td>
                    <td className="history-amount" data-direction={row.withdrawalAmount ? 'up' : undefined}>{format(row.withdrawalAmount)}</td>
                    <td className="history-memo">{row.memo}</td>
                    <td><button type="button" className="modal-action-cancel"
                        onClick={() => setEdit({...row, memo: row.memo ?? ''})}>{t('common:edit')}</button></td>
                </tr>)}</tbody>
            </table>
        </div> : <small className="tx-empty">{t('stockAnalysis.history.noData')}</small>)}
    </div>;
}
