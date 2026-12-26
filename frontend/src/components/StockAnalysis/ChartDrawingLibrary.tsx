import {useEffect, useRef, useState, type RefObject} from 'react';
import {Eye, EyeOff, Save, Trash2} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import type {IChartApi} from 'lightweight-charts';
import CustomSelect from '../CustomSelect/CustomSelect';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import {stockAnalysis} from '../../services/stockAnalysis';
import {chartDay} from './chartRuler';
import {alignDrawingSet, earliestDay, type chartMarkStore, type DrawingSet, type DrawingSummary} from './chartDrawingSet';
import {periodKey, type ChartInterval} from './chartData';
import './StockMemoDialog.css';

interface Props {
    symbol: string;
    interval: ChartInterval;
    chart: IChartApi | null;
    store: RefObject<ReturnType<typeof chartMarkStore> | null>;
    bars: readonly {day: string}[];
    loadOlder?: () => void;
    changeInterval: (interval: ChartInterval) => void;
    disabled: boolean;
    hidden: boolean;
    toggleHidden: () => void;
}

export default function ChartDrawingLibrary({symbol, interval, chart, store, bars, loadOlder,
    changeInterval, disabled, hidden, toggleHidden}: Props) {
    const firstDay = bars[0].day;
    const lastDay = bars[bars.length - 1].day;
    const {t} = useTranslation(['main', 'common']);
    const tr = (key: string) => t(`stockAnalysis.chartTools.${key}`);
    const [items, setItems] = useState<DrawingSummary[]>([]);
    const [selected, setSelected] = useState('');
    const [draft, setDraft] = useState<DrawingSet>();
    const [removing, setRemoving] = useState(false);
    const [pending, setPending] = useState<{id: string; data: DrawingSet}>();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);
    const begin = () => {
        request.current?.abort();
        setError('');
        request.current = new AbortController();
        return request.current;
    };
    const refresh = async () => {
        const {signal} = begin();
        try {
            const result = await stockAnalysis.listDrawings(symbol, signal);
            if (!signal.aborted) setItems(result);
        } catch {if (!signal.aborted) setError('drawingError');}
    };
    const select = async (id: string) => {
        const {signal} = begin();
        setBusy(true);
        try {
            const data = await stockAnalysis.getDrawings(symbol, id, signal);
            if (signal.aborted) return;
            setPending({id, data});
            if (interval !== data.interval) changeInterval(data.interval);
        } catch {if (!signal.aborted) setError('drawingError');}
        finally {if (!signal.aborted) setBusy(false);}
    };
    useEffect(() => {
        if (!pending) return;
        const timer = window.setTimeout(() => {setError('drawingError'); setPending(undefined);}, 30000);
        return () => window.clearTimeout(timer);
    }, [pending, firstDay, interval]);
    useEffect(() => {
        if (!pending || !chart) return;
        const {data, id} = pending;
        if (data.interval !== interval) return;
        if (loadOlder && periodKey(earliestDay(data), interval) < periodKey(firstDay, interval)) {
            loadOlder();
            return;
        }
        // Wait for the chart to install the new bars and finish the period shortcut's range update.
        const frame = requestAnimationFrame(() => {
            const scale = chart?.timeScale();
            const aligned = alignDrawingSet(data, bars);
            if (!disabled && !hidden && scale && store.current && aligned) {
                store.current.restore(aligned);
                scale.setVisibleRange({from: aligned.first, to: aligned.last});
                setSelected(id);
            } else setError('drawingError');
            setPending(undefined);
        });
        return () => cancelAnimationFrame(frame);
    }, [pending, interval, bars, firstDay, loadOlder, disabled, hidden, chart, store]);
    const openSave = () => {
        begin();
        const range = chart?.timeScale().getVisibleRange();
        const marks = store.current?.snapshot();
        if (!range || !marks || !(marks.drawings.length || marks.measurements.length)) {
            setError('drawingEmpty');
            return;
        }
        const first = chartDay(range.from) ?? firstDay;
        const last = chartDay(range.to) ?? lastDay;
        setDraft({...marks, first, last, interval, name: `${symbol} · ${first} – ${last}`});
    };
    const save = async () => {
        if (!draft?.name.trim() || busy) return;
        setBusy(true);
        setError('');
        try {
            const {id} = await stockAnalysis.saveDrawings(symbol, {...draft, name: draft.name.trim()});
            const {name, first, last, interval} = draft;
            setItems(previous => [{id, name: name.trim(), first, last, interval}, ...previous]);
            setSelected(id);
            setDraft(undefined);
        } catch {setError('drawingError');}
        finally {setBusy(false);}
    };
    const remove = async () => {
        begin();
        setBusy(true);
        try {
            await stockAnalysis.deleteDrawings(symbol, selected);
            setItems(previous => previous.filter(item => item.id !== selected));
            setSelected('');
        } catch {setError('drawingError');}
        finally {setBusy(false); setRemoving(false);}
    };
    const blocked = disabled || busy || !!pending;
    const active = items.find(item => item.id === selected && item.interval === interval);
    const visibility = tr(hidden ? 'showDrawings' : 'hideDrawings');
    return <>
        <button type="button" className="modal-action-cancel stock-chart-tool" disabled={blocked}
            onClick={toggleHidden} title={visibility} aria-label={visibility}>{hidden ? <EyeOff/> : <Eye/>}</button>
        <button type="button" className="modal-action-cancel stock-chart-tool" disabled={blocked || hidden}
            onClick={openSave} title={tr('saveDrawings')} aria-label={tr('saveDrawings')}><Save/></button>
        <CustomSelect className="stock-indicator-select" dropdownClassName="stock-drawing-dropdown" portal disabled={blocked || hidden}
            value={active?.id ?? ''} placeholder={busy || pending ? t('common:loading') : tr('savedDrawings')}
            ariaLabel={tr('savedDrawings')} onOpen={refresh} onChange={select}
            options={items.map(item => ({value: item.id, label: item.name,
                description: `${t(`stockAnalysis.interval.${item.interval}`)} · ${item.first} – ${item.last}`}))}
            footer={active && (close => <div className="stock-indicator-menu-actions">
                <button type="button" className="modal-action-cancel" title={t('common:delete')} aria-label={t('common:delete')} onClick={() => {close(); setRemoving(true);}}>
                    <Trash2 size={14}/>
                </button>
            </div>)}/>
        {draft && <ModalOverlay onClose={() => {if (!busy) {setDraft(undefined); setError('');}}} captureEscape aria-labelledby="drawing-title">
            <form className="stock-memo-dialog" onSubmit={event => {event.preventDefault(); void save();}}>
                <h2 id="drawing-title">{tr('saveDrawings')}</h2>
                <input autoFocus required maxLength={80} aria-label={tr('saveDrawings')} value={draft.name} disabled={busy}
                    onFocus={event => event.target.select()} onChange={event => setDraft({...draft, name: event.target.value})}/>
                {error && <p role="alert">{tr(error)}</p>}
                <footer>
                    <button type="button" className="modal-action-cancel" disabled={busy} onClick={() => {setDraft(undefined); setError('');}}>{t('common:cancel')}</button>
                    <button type="submit" className="modal-action-submit" disabled={busy || !draft.name.trim()}>{t('common:save')}</button>
                </footer>
            </form>
        </ModalOverlay>}
        {removing && active && <ConfirmModal title={tr('deleteDrawings')} description={active.name} loading={busy}
            onClose={() => setRemoving(false)} options={[{value: 'cancel', label: t('common:cancel')},
                {value: 'delete', label: t('common:delete'), variant: 'danger'}]}
            onSelect={value => value === 'delete' ? void remove() : setRemoving(false)}/>}
        {error && !draft && <ConfirmModal title={tr(error)} onClose={() => setError('')}
            options={[{value: 'ok', label: t('common:confirm')}]} onSelect={() => setError('')}/>}
    </>;
}
