import {useEffect, useState} from 'react';
import {balance, localTradeDay} from '../../services/manualTrade';
import {stockRequest} from '../../services/vyvowStock';
import CustomSelect from '../CustomSelect/CustomSelect';
import type {Account} from './brokerages';
import StockLoadingIndicator from './StockLoadingIndicator';
import {useTradeLabels} from './useTradeLabels';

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
    return <div className="trade-stack trade-scroll">
        <form className="trade-line" inert={!!edit} onSubmit={event => {event.preventDefault(); reload(filters);}}>
            <CustomSelect portal ariaLabel={tr('history')} value={filters.detailType}
                options={['ALL', 'DEPOSIT', 'WITHDRAW'].map(value => ({value, label: tr(value)}))}
                onChange={detailType => setFilters({...filters, detailType})}/>
            {(['startDate', 'endDate'] as const).map(key => <label className="trade-form" key={key}>{tr(key)}
                <input type="date" value={filters[key]} min={key === 'endDate' ? filters.startDate : undefined}
                    onChange={event => setFilters({...filters, [key]: event.target.value})}/></label>)}
            <button className="modal-action-submit">{t('stockAnalysis.trends.search')}</button>
            <button type="button" className="modal-action-cancel" onClick={() => setEdit({
                createdAt: localTradeDay(), depositAmount: 0, withdrawalAmount: 0, memo: '',
            })}>{tr('addEntry')}</button>
        </form>
        {error && <p role="alert">{t('stockAnalysis.connection.failed')}</p>}
        {!entries && !error && <StockLoadingIndicator title={tr('history')} iconOnly/>}
        {entries && <div className="trade-line">
            {tr('daysCount')} {format(days)} · {tr('DEPOSIT')} {format(deposits)} · {tr('WITHDRAW')} {format(withdrawals)}
            <b>{tr('netDeposit')} {format(net)}</b><b>{tr('total')} {format(total)}</b>{profit(total - net, net)}
        </div>}
        {edit && <form className="trade-form trade-card" inert={saving} onSubmit={event => {event.preventDefault(); void save(edit);}}>
            <div className="trade-columns">
                <label>{tr('entryDate')}<input type="date" required disabled={!!edit.id} value={edit.createdAt}
                    onChange={event => setEdit({...edit, createdAt: event.target.value})}/></label>
                {(['depositAmount', 'withdrawalAmount'] as const).map(key => <label key={key}>{tr(key === 'depositAmount' ? 'DEPOSIT' : 'WITHDRAW')}
                    <input type="number" min="0" required disabled={!amountsEditable} value={Number.isNaN(edit[key]) ? '' : edit[key]}
                        onChange={event => setEdit({...edit, [key]: event.target.valueAsNumber})}/></label>)}
                <label>{tr('memo_btn')}<input value={edit.memo} onChange={event => setEdit({...edit, memo: event.target.value})}/></label>
            </div>
            <div className="trade-line trade-submit"><button type="button" className="modal-action-cancel" onClick={() => setEdit(undefined)}>{t('common:cancel')}</button>
                <button className="modal-action-submit">{t('common:save')}</button></div>
        </form>}
        {!edit && entries?.map(row => <article className="trade-card trade-account" key={row.id}>
            <div><small>{row.id}</small>{row.createdAt}</div>
            <div>{tr('DEPOSIT')} {format(row.depositAmount)}<br/>{tr('WITHDRAW')} {format(row.withdrawalAmount)}</div>
            <div>{row.memo}</div>
            <button className="modal-action-cancel" onClick={() => setEdit({...row, memo: row.memo ?? ''})}>{t('common:edit')}</button>
        </article>)}
    </div>;
}
