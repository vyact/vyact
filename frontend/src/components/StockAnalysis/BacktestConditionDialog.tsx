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
    const tr = (key: string) => t('stockAnalysis.backtest.' + key);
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
            <header className="stock-memo-heading"><h2>{title} · {query.pickQuarter}Q</h2><ModalCloseButton onClick={cancel}/></header>
            <label>{tr('conditionName')}<input autoFocus required value={name} onChange={e => setName(e.target.value)}/></label>
            <label>{tr('conditionMemo')}<textarea rows={4} value={memo} onChange={e => setMemo(e.target.value)}/></label>
            <div className="trade-line"><BacktestHelp label={tr('useStrategy')} help={tr('useStrategyDesc')}/><ToggleSwitch label={tr('useStrategy')} checked={strategy} onChange={setStrategy}/></div>
            {conflict && <div role="alert">{tr(current ? 'conflict' : 'replace')} · {other.name}</div>}
            {error && <div role="alert">{t('stockAnalysis.connection.failed')}</div>}
            <footer><button type="button" className="modal-action-cancel" onClick={cancel}>{t('common:cancel')}</button>
                <button className="modal-action-submit" disabled={disabled}>{current ? tr('edit') : t('common:save')}</button></footer>
        </form>
    </ModalOverlay>;
}
