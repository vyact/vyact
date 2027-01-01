import {localDay} from '../common/DateInput/calendarDays';
import CalendarDate from '../common/DateInput/CalendarDate';
import '../common/WorkspaceLayout/WorkspaceBrand.css';
import {formatCalendarDate} from '../common/DateInput/formatCalendarDate';
import DateInput from '../common/DateInput/DateInput';
import ChatAttachButton from '../common/ChatAttachButton/ChatAttachButton';
import {addToChat} from '../../utils/chatDraft';
import {useId, useState} from 'react';
import {CalendarDays, Percent, RotateCcw} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import CalculatorModal from './CalculatorModal';
import ModalTabs from '../common/ModalTabs/ModalTabs';
import AmountButtons from '../CalcStudio/AmountButtons';
import {formatAmountInput, parseAmountInput} from '../CalcStudio/amountFormat';
import '../CalcStudio/CalcStudio.css';
import './QuickCalculators.css';
import {calculateReturn, calculateTripDays, calculateArrival} from './calculations';

export type CalculatorKind = 'returns' | 'travel';
export default function QuickCalculators({kind, onClose}: {kind: CalculatorKind; onClose?: () => void}) {
    const {t, i18n} = useTranslation('main');
    const id = useId();
    const [tab, setTab] = useState(0);
    const [base, setBase] = useState('');
    const [current, setCurrent] = useState('');
    const [years, setYears] = useState('');
    const [start, setStart] = useState(() => localDay());
    const [end, setEnd] = useState('');
    const [days, setDays] = useState('');
    const [inclusive, setInclusive] = useState(true);
    const travel = kind === 'travel';
    const modal = Boolean(onClose);
    const resetInputs = () => {
        if (travel) {setStart(localDay()); setEnd(''); setDays(''); setInclusive(true);}
        else {setBase(''); setCurrent(''); setYears('');}
    };
    const tabs = travel ? ['duration', 'arrival'] : ['change', 'annual'];
    const title = t(`quickCalculators.${travel ? 'travelTitle' : 'returnTitle'}`);
    const validRate = calculateReturn(base, current, tab === 1 ? years : undefined);
    const duration = calculateTripDays(start, end, inclusive);
    const arrivalTime = travel && tab === 1 ? calculateArrival(start, days, inclusive) : null;
    const formatTripDate = (timestamp: number) =>
        formatCalendarDate(timestamp, i18n.language, {long: true, showWeekday: true});
    const arrival = arrivalTime !== null ? formatTripDate(arrivalTime) : null;
    const format = (value: number) => new Intl.NumberFormat(i18n.language, {maximumFractionDigits: 2}).format(value);
    const hasResult = travel ? tab === 0 ? duration !== null : arrival !== null : validRate !== null;
    const result = travel ? tab === 0 ? duration === null ? '—' : t('quickCalculators.dayCount', {count: duration}) : arrival ?? '—'
                        : validRate === null ? '—' : `${validRate > 0 ? '+' : ''}${format(validRate)}%`;
    const exportToChat = () => {
        if (!hasResult) return;
        const title = t(`quickCalculators.${tabs[tab]}`);
        const rows: [string, string | boolean][] = [];
        if (travel) {
            rows.push(
                [t('quickCalculators.start'), formatTripDate(Date.parse(start))],
                [t('quickCalculators.end'), tab === 0 ? formatTripDate(Date.parse(end)) : result],
                [t('quickCalculators.days'), tab === 0 ? String(duration) : days],
                [t('quickCalculators.includeStart'), inclusive],
            );
        } else {
            rows.push([t('quickCalculators.base'), base], [t('quickCalculators.current'), current]);
            if (tab === 1) rows.push([t('quickCalculators.years'), years]);
            rows.push([title, result]);
        }
        const text = [`## ${title}`, ...rows.map(([label, value]) => `- ${label}: ${value}`)].join('\n');
        addToChat({title, text, calculation: {result, arrivalTime: arrivalTime ?? undefined}});
        onClose?.();
    };
    const resetButton = <button type="button" className="modal-action-cancel" onClick={resetInputs}
        disabled={!onClose && !base && !current && !years}>
        <RotateCcw size={14} aria-hidden="true"/>
        {t('calcStudio.reset')}
    </button>;
    const content = (
        <div className="quick-calculator-content">
            <div className="quick-calculator-tabs">
                <ModalTabs tabs={tabs.map((key, index) => ({key: String(index), label: t(`quickCalculators.${key}`)}))}
                    activeKey={String(tab)} onChange={key => {
                        const nextTab = Number(key);
                        if (!modal && nextTab !== tab) resetInputs();
                        setTab(nextTab);
                    }}/>
            </div>
            <div>
                {onClose && <p className="quick-calculator-hint">{t(`quickCalculators.${tabs[tab]}Hint`)}</p>}
                <div className={`calc-studio-fields quick-calculator-fields${travel ? ' quick-calculator-fields--travel' : ''}`}>
                    {travel ? <>
                        <label className="calc-studio-field">{t('quickCalculators.start')}<DateInput showWeekday label={t('quickCalculators.start')} value={start} onChange={setStart}/></label>
                        {tab === 0 ? <label className="calc-studio-field">{t('quickCalculators.end')}<DateInput showWeekday label={t('quickCalculators.end')} min={start} value={end} onChange={setEnd}/></label>
                            : <label className="calc-studio-field">{t('quickCalculators.days')}<input type="number" min={Number(inclusive)} step="1" value={days} onChange={event => setDays(event.target.value)}/></label>}
                        <label className="quick-calculator-checkbox"><input type="checkbox" checked={inclusive} onChange={event => setInclusive(event.target.checked)}/>{t('quickCalculators.includeStart')}</label>
                    </> : <>
                        {[{key: 'base', value: base, setter: setBase}, {key: 'current', value: current, setter: setCurrent}].map(({key, value, setter}) => <div className="calc-studio-field" key={key}>
                            <label htmlFor={`${id}-return-${key}`}>{t(`quickCalculators.${key}`)}</label>
                            <input id={`${id}-return-${key}`} type="text" inputMode="decimal" placeholder="0" value={formatAmountInput(value, i18n.language)} onChange={event => {
                                const parsed = parseAmountInput(event.target.value, i18n.language);
                                if (parsed !== null) setter(parsed);
                            }}/>
                            <AmountButtons fieldLabel={t(`quickCalculators.${key}`)} onAdjust={amount => setter(amount === null ? '' : String((Number(value) || 0) + amount))}/>
                        </div>)}
                        {tab === 1 && <label className="calc-studio-field">{t('quickCalculators.years')}<input type="number" min="0.01" step="any" value={years} onChange={event => setYears(event.target.value)}/></label>}
                    </>}
                </div>
                <div className={`quick-calculator-result${!travel && validRate !== null ? validRate > 0 ? ' is-positive' : validRate < 0 ? ' is-negative' : '' : ''}`} data-empty={!hasResult} data-result={kind}>
                    <div className="quick-calculator-result-header">
                        <span>{t(`quickCalculators.${travel ? tab === 0 ? 'days' : 'end' : tabs[tab]}`)}</span>
                        {!onClose && resetButton}
                    </div>
                    <strong role="status" aria-live="polite">
                        {arrivalTime !== null ? <CalendarDate timestamp={arrivalTime} long/> : result}
                    </strong>
                </div>
                {onClose && <div className="quick-calculator-footer">
                    {resetButton}
                    <ChatAttachButton disabled={!hasResult} onClick={exportToChat}/>
                </div>}
            </div>
        </div>
    );
    return onClose ? <CalculatorModal title={title} onClose={onClose} icon={travel ? CalendarDays : Percent}>
        {content}
    </CalculatorModal> : <div className="calc-studio quick-calculator quick-calculator--embedded">{content}</div>;
}
