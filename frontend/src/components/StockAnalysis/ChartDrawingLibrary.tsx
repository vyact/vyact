import {useEffect, useRef, useState, type RefObject} from 'react';
import {Eye, EyeOff, Pencil, Save, Trash2} from 'lucide-react';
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
    const [saveTarget, setSaveTarget] = useState<DrawingSummary>();
    const active = items.find(item => item.id === selected && item.interval === interval);
    const [checked, setChecked] = useState<string[]>();
    const [removing, setRemoving] = useState<DrawingSummary[]>([]);
    const toggleChecked = (id: string) => setChecked(ids => ids?.includes(id)
        ? ids.filter(value => value !== id) : [...(ids ?? []), id]);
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
        setChecked(undefined);
        const {signal} = begin();
        try {
            const result = await stockAnalysis.listDrawings(symbol, signal);
            if (!signal.aborted) setItems(result);
        } catch {if (!signal.aborted) setError('drawingError');}
    };
    const select = async (id: string) => {
        const {signal} = begin();
        if (id === active?.id) {
            store.current?.restore({drawings: [], measurements: []});
            setSelected('');
            return;
        }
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
        setSaveTarget(active);
        setDraft({...marks, first, last, interval, name: `${symbol} · ${first} – ${last}`});
    };
    const save = async (target?: DrawingSummary) => {
        if (!draft?.name.trim() || busy) return;
        setBusy(true);
        setError('');
        try {
            const name = target?.name ?? draft.name.trim();
            const {id} = await stockAnalysis.saveDrawings(symbol, {...draft, name}, target?.id);
            const {first, last, interval} = draft;
            setItems(previous => [{id, name, first, last, interval}, ...previous.filter(item => item.id !== id)]);
            setSelected(id);
            setDraft(undefined);
            setSaveTarget(undefined);
        } catch {setError('drawingError');}
        finally {setBusy(false);}
    };
    const remove = async () => {
        if (!removing.length || busy) return;
        begin();
        setBusy(true);
        const results = await Promise.allSettled(removing.map(item => stockAnalysis.deleteDrawings(symbol, item.id)));
        const deleted = new Set(removing.filter((_, index) => results[index].status === 'fulfilled').map(item => item.id));
        setItems(previous => previous.filter(item => !deleted.has(item.id)));
        if (deleted.has(selected)) setSelected('');
        if (deleted.size !== removing.length) setError('drawingError');
        setBusy(false);
        setRemoving([]);
    };
    const blocked = disabled || busy || !!pending;
    const visibility = tr(hidden ? 'showDrawings' : 'hideDrawings');
    return <>
        <button type="button" className="modal-action-cancel stock-chart-tool" disabled={blocked}
            onClick={toggleHidden} title={visibility} aria-label={visibility}>{hidden ? <EyeOff/> : <Eye/>}</button>
        <button type="button" className="modal-action-cancel stock-chart-tool" disabled={blocked || hidden}
            onClick={openSave} title={tr('saveDrawings')} aria-label={tr('saveDrawings')}><Save/></button>
        <CustomSelect className="stock-indicator-select" dropdownClassName="stock-drawing-dropdown" portal disabled={blocked || hidden}
            value={active?.id ?? ''} placeholder={busy || pending ? t('common:loading') : tr('savedDrawings')}
            ariaLabel={tr('savedDrawings')} onOpen={refresh} onChange={checked ? toggleChecked : select}
            selectedValues={checked} closeOnSelect={!checked}
            options={items.map(item => ({value: item.id, label: item.name}))}
            renderOption={checked ? (option, isChecked) => <>
                <input type="checkbox" checked={isChecked} readOnly tabIndex={-1} aria-hidden="true"/>
                <span className="custom-select-item-copy"><span className="custom-select-item-label">{option.label}</span></span>
            </> : undefined}
            footer={items.length > 0 && (close => <div className="stock-drawing-actions">
                {checked ? <>
                    <button type="button" className="modal-action-cancel" onClick={() => setChecked(undefined)}>{t('common:cancel')}</button>
                    <button type="button" className="modal-action-cancel stock-drawing-delete" disabled={!checked.length}
                        onClick={() => {
                            setRemoving(items.filter(item => checked.includes(item.id)));
                            setChecked(undefined);
                            close();
                        }}>
                        <Trash2 size={13}/>{t('common:delete')} ({checked.length})
                    </button>
                </> : <button type="button" className="modal-action-cancel" onClick={() => setChecked([])}>
                    <Pencil size={13}/>{t('common:edit')}
                </button>}
            </div>)}/>
        {draft && !saveTarget && <ModalOverlay onClose={() => {if (!busy) {setDraft(undefined); setError('');}}} captureEscape aria-labelledby="drawing-title">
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
        {draft && saveTarget && <ConfirmModal actionLayout="horizontal" title={tr('saveDrawings')} description={saveTarget.name}
            loading={busy} loadingValue="overwrite" onClose={() => {setDraft(undefined); setSaveTarget(undefined); setError('');}}
            options={[{value: 'cancel', label: t('common:cancel')}, {value: 'new', label: tr('saveNew')},
                {value: 'overwrite', label: tr('overwrite'), variant: 'primary'}]}
            onSelect={value => {
                if (value === 'overwrite') return void save(saveTarget);
                setError('');
                setSaveTarget(undefined);
                if (value === 'cancel') setDraft(undefined);
            }}>
            {error && <p role="alert">{tr(error)}</p>}
        </ConfirmModal>}
        {removing.length > 0 && <ConfirmModal className="stock-drawing-confirm" actionLayout="horizontal" title={tr('deleteDrawings')} details={removing.map(item => item.name)} loading={busy} loadingValue="delete"
            onClose={() => setRemoving([])} options={[{value: 'cancel', label: t('common:cancel')},
                {value: 'delete', label: t('common:delete'), variant: 'danger'}]}
            onSelect={value => value === 'delete' ? void remove() : setRemoving([])}/>}
        {error && !draft && <ConfirmModal title={tr(error)} onClose={() => setError('')}
            options={[{value: 'ok', label: t('common:confirm')}]} onSelect={() => setError('')}/>}
    </>;
}
