import {useBacktestValues} from './BacktestValues';
import BacktestHelp from './BacktestHelp';
import {useEffect, useRef, useState} from 'react';
import {saveCondition, type BacktestQuery, type SavedCondition} from '../../services/backtest';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ModalCloseButton from '../common/ModalOverlay/ModalCloseButton';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import {useTradeLabels} from './useTradeLabels';
import './StockMemoDialog.css';

export default function BacktestConditionDialog({query, current, rows, close, saved}: {
    query: BacktestQuery; current?: SavedCondition; rows: SavedCondition[]; close: () => void;
    saved: (rows: SavedCondition[], selected: string) => void;
}) {
    const {t} = useTradeLabels();
    const {tr, amount} = useBacktestValues();
    const [name, setName] = useState(current?.name ?? '');
    const [memo, setMemo] = useState(current?.memo ?? '');
    const [strategy, setStrategy] = useState(current?.useStrategy === 'Y');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(false);
    const controller = useRef<AbortController | null>(null);
    useEffect(() => () => controller.current?.abort(), []);
    const other = rows.find(c => c.id !== current?.id && c.quarter === query.pickQuarter && c.useStrategy === 'Y');
    const conflict = strategy && other;
    const title = tr(current ? 'update_backtest_condition' : 'save_backtest_condition');
    const cancel = () => {if (!busy) close();};
    const disabled = busy || !name.trim() || Boolean(current && conflict);
    async function submit() {
        if (disabled) return;
        setBusy(true);
        setError(false);
        const request = new AbortController();
        controller.current = request;
        try {
            const next = await saveCondition(query, {bcId: current?.id, bcName: name.trim(), bcMemo: memo.trim(),
                useStrategy: strategy ? 'Y' : 'N'}, request.signal);
            const created = next.find(c => c.name === name.trim() && c.quarter === query.pickQuarter && !rows.some(r => r.id === c.id));
            if (!request.signal.aborted) saved(next, String(current?.id ?? created?.id ?? ''));
        } catch {
            if (!request.signal.aborted) {setBusy(false); setError(true);}
        }
    }
    return <ModalOverlay onClose={cancel} captureEscape closeOnBackdrop aria-label={title}>
        <form className="stock-memo-dialog trade-form bt-editor" onSubmit={e => {e.preventDefault(); void submit();}}>
            <header className="stock-memo-heading"><h2>{title}</h2><ModalCloseButton onClick={cancel}/></header>
            <dl className="bt-condition-summary">
                <dt>{tr('pickQuarter')}</dt><dd>{query.pickQuarter}</dd>
                <dt>{t('stockAnalysis.market')}</dt><dd>{query.market === 'ALL' ? t('stockAnalysis.allStocks') : query.market}</dd>
                <dt>{t('stockAnalysis.ranking.MCAP')}</dt><dd>{tr(query.mc)}</dd>
                <dt>{tr('marketCapPer')}</dt><dd>{query.mcValue}%</dd>
                <dt>{tr('buySellPoint')}</dt><dd className="bt-wide">{tr(query.tradeTimingPoint)}</dd>
                <dt>{tr('buyDays')}</dt><dd>{query.adjustedBuyDays}</dd>
                <dt>{tr('sellDays')}</dt><dd>{query.adjustedSellDays}</dd>
                <dt>{tr('filter1')}</dt><dd className="bt-wide bt-filter-tags">
                    {query.filter1.map(filter => <span key={filter}>{filter}</span>)}
                </dd>
                <dt>{tr('totalStockCnt')}</dt><dd>{query.finalInvestedStockCount}</dd>
                <dt>{tr('minTradingValue')}</dt><dd>{amount(query.minTradingValue)}</dd>
            </dl>
            <div className="bt-condition-row">
                <BacktestHelp label={tr('useStrategy')} help={tr('useStrategyDesc')}/>
                <ToggleSwitch label={tr('useStrategy')} checked={strategy} onChange={setStrategy}/>
            </div>
            {conflict && <div role="alert">{tr(current ? 'conflict' : 'replace')} · {other.name}</div>}
            {error && <div role="alert">{t('stockAnalysis.connection.failed')}</div>}
            <label className="bt-condition-row">{tr('conditionName')}
                <input autoFocus required placeholder={tr('conditionName')} value={name} onChange={e => setName(e.target.value)}/>
            </label>
            <label className="bt-condition-row">{tr('conditionMemo')}
                <textarea rows={5} placeholder={tr('conditionMemo')} value={memo} onChange={e => setMemo(e.target.value)}/>
            </label>
            <footer><button type="button" className="modal-action-cancel" onClick={cancel}>{t('common:cancel')}</button>
                <button className="modal-action-submit" disabled={disabled}>{current ? tr('edit') : t('common:save')}</button></footer>
        </form>
    </ModalOverlay>;
}
