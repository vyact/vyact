import {useEffect, useId, useRef, useState} from 'react';
import {ArrowLeft, CalendarClock, Check, ChevronDown, CircleMinus, CircleX, Clock3, FlaskConical, History, LoaderCircle, AlignLeft, Package, Play, Plus, Trash2} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {scheduledTasks} from '../../../services/scheduledTasks';
import type {ScheduledRun, ScheduledTask, ScheduledTaskInput} from '../../../services/scheduledTasks';
import CustomSelect from '../../CustomSelect/CustomSelect';
import ConfirmModal from '../../common/ConfirmModal/ConfirmModal';
import ToggleSwitch from '../../common/ToggleSwitch/ToggleSwitch';
import {ApiError} from '../../../utils/apiError';
import ScheduledPythonEditor from './ScheduledPythonEditor';
import '../../common/SettingsIconButton/SettingsIconButton.css';
import './ScheduledTasksSection.css';

const DEFAULT_CRON = '0 0 9 * * *';
const NEW_TASK: ScheduledTaskInput = {name: '', cron: DEFAULT_CRON, timezone: null, enabled: true, python_code: '', requirements: ''};
type TaskRunStatus = ScheduledRun['status'] | 'timedOut';

function TaskStatus({status, label, live = true}: {status: TaskRunStatus; label: string; live?: boolean}) {
    const Icon = status === 'running' ? LoaderCircle : status === 'succeeded' ? Check : status === 'interrupted' ? CircleMinus : CircleX;
    return <span className="scheduled-tasks-status" data-status={status} role={live ? 'status' : undefined}>
        <Icon className={status === 'running' ? 'scheduled-tasks-run-spinner' : undefined} size={14} aria-hidden="true"/>
        {label}
    </span>;
}

export default function ScheduledTasksSection() {
    const {t, i18n} = useTranslation('settings');
    const formId = useId();
    const [tasks, setTasks] = useState<ScheduledTask[] | null>(null);
    const [pendingEnabled, setPendingEnabled] = useState<Partial<Record<string, boolean>>>({});
    const enabledRevision = useRef(0);
    const [selected, setSelected] = useState<string | null>(null);
    const [scheduleMode, setScheduleMode] = useState(true);
    const [draft, setDraft] = useState<ScheduledTaskInput | null>(null);
    const [zones, setZones] = useState<{local: string; options: string[]} | null>(null);
    const [validation, setValidation] = useState<{cron: string; timezone: string; valid: boolean} | null>(null);
    const [error, setError] = useState(false);
    const [busy, setBusy] = useState(false);
    const [formatting, setFormatting] = useState(false);
    const [formatError, setFormatError] = useState<'formatError' | 'formatSyntaxError' | 'formatUnavailable' | null>(null);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [manualRun, setManualRun] = useState<{scheduledAt: string} | 'failed' | null>(null);
    const [testStatus, setTestStatus] = useState<TaskRunStatus | null>(null);
    const [testOutput, setTestOutput] = useState('');
    const [testTruncated, setTestTruncated] = useState(false);
    const testAbort = useRef<AbortController | null>(null);
    const editorScroll = useRef<HTMLFormElement | null>(null);

    const label = (key: string) => t(`scheduledTasks.${key}`);
    const current = tasks?.find(task => task.id === selected);
    const completedRun = manualRun && manualRun !== 'failed'
        ? current?.history.find(run => run.scheduled_at === manualRun.scheduledAt)
        : undefined;
    const manualStatus = manualRun === 'failed' ? 'failed' : completedRun?.status ?? (manualRun ? 'running' : null);
    const running = Boolean(current?.active || current?.manual || manualStatus === 'running');
    const cron = scheduleMode ? draft?.cron : null;
    const timezone = draft?.timezone ?? zones?.local ?? '';
    const scheduleValidated = validation?.cron === cron && validation?.timezone === timezone;
    const testRunning = testStatus === 'running';
    const testResultStatus = testRunning ? null : testStatus;
    const editorLocked = busy || running || formatting || testRunning;
    const traceback = testStatus === 'failed' ? testOutput.lastIndexOf('Traceback (most recent call last):') : -1;
    const testErrorSummary = traceback >= 0 ? testOutput.slice(traceback).match(/^\w[\w.]*: .+$/m)?.[0] : undefined;
    const pythonCode = draft?.python_code ?? '';
    const canSave = Boolean(draft?.name.trim() && draft.python_code.trim()
        && (!scheduleMode || (scheduleValidated && validation?.valid)) && !editorLocked);

    useEffect(() => {
        if (!testResultStatus && (!manualStatus || manualStatus === 'running')) return;
        const editor = editorScroll.current;
        if (editor) editor.scrollTop = editor.scrollHeight;
    }, [testResultStatus, manualStatus]);

    useEffect(() => {
        let cancelled = false;
        const refresh = () => {
            const revision = enabledRevision.current;
            void scheduledTasks.list().then(items => {
                if (!cancelled && revision === enabledRevision.current) setTasks(items);
            }).catch(() => {
                if (!cancelled) setError(true);
            });
        };
        refresh();
        void scheduledTasks.timezones().then(data => {
            if (!cancelled) setZones(data);
        }).catch(() => {
            if (!cancelled) setError(true);
        });
        const timer = window.setInterval(refresh, 3000);
        return () => {
            cancelled = true;
            window.clearInterval(timer);
            testAbort.current?.abort();
        };
    }, []);

    useEffect(() => {
        if (typeof cron !== 'string' || !timezone) return;
        let cancelled = false;
        const timer = window.setTimeout(() => {
            const validate = (valid: boolean) => {
                if (!cancelled) setValidation({cron, timezone, valid});
            };
            void scheduledTasks.validate(cron, timezone).then(result => validate(result.valid)).catch(() => validate(false));
        }, 300);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [cron, timezone]);

    const resetTest = () => {
        testAbort.current?.abort();
        setTestStatus(null);
        setTestOutput('');
        setTestTruncated(false);
    };

    const select = (task?: ScheduledTask) => {
        resetTest();
        setManualRun(null);
        setFormatError(null);
        setSelected(task?.id ?? null);
        setScheduleMode(task?.cron !== null);
        setDraft(task ? {
            name: task.name, cron: task.cron ?? DEFAULT_CRON, timezone: task.timezone ?? null, enabled: task.cron === null || task.enabled, python_code: task.python_code ?? '', requirements: task.requirements ?? '',
        } : NEW_TASK);
        setError(false);
    };

    const closeEditor = () => {
        resetTest();
        setManualRun(null);
        setDraft(null);
        setSelected(null);
    };

    const change = <K extends keyof ScheduledTaskInput,>(key: K, value: ScheduledTaskInput[K]) => {
        setDraft(state => state && ({...state, [key]: value}));
    };

    const perform = async (action: () => Promise<void>) => {
        setBusy(true);
        setError(false);
        try {
            await action();
            const revision = enabledRevision.current;
            const items = await scheduledTasks.list();
            if (revision === enabledRevision.current) setTasks(items);
        } catch {
            setError(true);
        } finally {
            setBusy(false);
        }
    };

    const toggleEnabled = async (id: string, enabled: boolean) => {
        setPendingEnabled(previous => ({...previous, [id]: enabled}));
        setError(false);
        try {
            const updated = await scheduledTasks.setEnabled(id, enabled);
            enabledRevision.current += 1;
            setTasks(items => items?.map(task => task.id === id ? {...task, enabled: updated.enabled} : task) ?? null);
        } catch {
            setError(true);
        } finally {
            setPendingEnabled(previous => {
                const next = {...previous};
                delete next[id];
                return next;
            });
        }
    };

    const formatCode = async () => {
        setFormatting(true);
        setFormatError(null);
        try {
            const result = await scheduledTasks.format(pythonCode);
            change('python_code', result.python_code);
        } catch (error) {
            if (error instanceof ApiError && error.status === 422) {
                setFormatError('formatSyntaxError');
            } else if (error instanceof ApiError && (error.status === 404 || error.status === 405)) {
                setFormatError('formatUnavailable');
            } else {
                setFormatError('formatError');
            }
        } finally {
            setFormatting(false);
        }
    };

    const testCode = async (code: string, requirements: string) => {
        resetTest();
        setManualRun(null);
        const controller = new AbortController();
        testAbort.current = controller;
        setTestStatus('running');
        try {
            await scheduledTasks.test(code, requirements, event => {
                if (controller.signal.aborted) return;
                if (event.output) setTestOutput(output => output + event.output);
                if (event.status) setTestStatus(event.status);
                if (event.truncated) setTestTruncated(true);
            }, controller.signal);
        } catch {
            if (!controller.signal.aborted) setTestStatus('failed');
        }
    };

    const date = (value: string, zone = timezone) => new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'short', timeStyle: 'short', timeZone: zone || undefined,
    }).format(new Date(value));

    return (
        <div className="scheduled-tasks">
            <div className="scheduled-tasks-toolbar scheduled-tasks-header">
                <div className="scheduled-tasks-heading">
                    {draft && <button className="settings-icon-button scheduled-tasks-back"
                        type="button" aria-label={label('back')} disabled={busy || formatting} onClick={closeEditor}>
                        <ArrowLeft size={15} aria-hidden="true"/>
                    </button>}
                    <h3>{label('title')}</h3>
                </div>
                <div className="scheduled-tasks-actions">
                    {draft ? <>
                        {selected && <button className="settings-save-btn scheduled-tasks-action scheduled-tasks-action--danger"
                            type="button" disabled={editorLocked} onClick={() => setConfirmDelete(true)}>
                            <Trash2 size={15} aria-hidden="true"/>{t('common:delete')}
                        </button>}
                        <button className="settings-save-btn scheduled-tasks-action" type="submit" form={formId} disabled={!canSave}>
                            <Check size={15} aria-hidden="true"/>{t('common:save')}
                        </button>
                    </> : <button className="settings-save-btn scheduled-tasks-action" type="button" disabled={busy} onClick={() => select()}>
                        <Plus size={15} aria-hidden="true"/>{label('add')}
                    </button>}
                </div>
            </div>
            {!draft && (
                tasks?.length ? <div className="scheduled-tasks-list">
                    {tasks.map(task => {
                        const lastRun = task.active ?? task.history[0];
                        const taskRunning = Boolean(task.active || task.manual);
                        const savingEnabled = pendingEnabled[task.id] !== undefined;
                        const taskTimezone = task.timezone ?? zones?.local ?? '';
                        return <article className="scheduled-tasks-card" key={task.id}>
                            <div className="scheduled-tasks-list-row">
                                <button type="button" disabled={busy || savingEnabled} onClick={() => select(task)}>
                                    <span className="scheduled-tasks-list-details">
                                        <strong>{task.name}</strong>
                                        <span className="scheduled-tasks-list-meta">
                                            <code>{task.cron ?? label('manualMode')}</code>
                                            <small>
                                                <Clock3 size={13} aria-hidden="true"/>
                                                {lastRun ? <span>{label('lastRun')} <time dateTime={lastRun.started_at}>
                                                    {date(lastRun.started_at, taskTimezone)}
                                                </time></span> : label('neverRun')}
                                            </small>
                                            {lastRun && <TaskStatus status={lastRun.status} label={label(lastRun.status)}/>}
                                        </span>
                                    </span>
                                </button>
                                <div className="scheduled-tasks-list-actions" data-saving-enabled={savingEnabled || undefined}>
                                    {task.cron !== null && <ToggleSwitch checked={pendingEnabled[task.id] ?? task.enabled} disabled={busy || taskRunning || savingEnabled}
                                        label={t('scheduledTasks.toggleTask', {name: task.name})}
                                        onChange={enabled => void toggleEnabled(task.id, enabled)}/>}
                                    <button className="settings-icon-button scheduled-tasks-list-run" type="button"
                                        aria-label={`${label(taskRunning ? 'running' : 'run')} · ${task.name}`}
                                        title={label(taskRunning ? 'running' : 'run')} disabled={busy || taskRunning || savingEnabled}
                                        onClick={() => void perform(async () => {
                                            await scheduledTasks.run(task.id);
                                        })}>
                                        {taskRunning ? <LoaderCircle className="scheduled-tasks-run-spinner" size={16} aria-hidden="true"/> : <Play size={15} aria-hidden="true"/>}
                                    </button>
                                </div>
                            </div>
                            {task.history.length > 0 && <details className="scheduled-tasks-history">
                                <summary>
                                    <History size={14} aria-hidden="true"/>{label('history')}
                                    <ChevronDown size={14} aria-hidden="true"/>
                                </summary>
                                <ol className="scheduled-tasks-history-list">{task.history.map(run => <li key={run.id}>
                                    <TaskStatus status={run.status} label={label(run.status)} live={false}/>
                                    <div className="scheduled-tasks-history-times">
                                        <span>{label('startedAt')} <time dateTime={run.started_at}>{date(run.started_at, taskTimezone)}</time></span>
                                        {run.finished_at && <span>{label('finishedAt')} <time dateTime={run.finished_at}>{date(run.finished_at, taskTimezone)}</time></span>}
                                    </div>
                                </li>)}</ol>
                            </details>}
                        </article>;
                    })}
                </div> : <div className="scheduled-tasks-empty">
                    {tasks && <span className="scheduled-tasks-empty-icon"><CalendarClock size={27} strokeWidth={1.6} aria-hidden="true"/></span>}
                    {tasks ? <p>{label('empty')}</p> : !error && <p role="status">{t('common:loading')}</p>}
                </div>
            )}
            {draft && <form ref={editorScroll} id={formId} className="scheduled-tasks-editor-scroll" onSubmit={event => {
                event.preventDefault();
                if (!canSave) return;
                void perform(async () => {
                    await scheduledTasks.save(selected, {
                        ...draft,
                        name: draft.name.trim(),
                        cron: scheduleMode ? draft.cron : null,
                        timezone: scheduleMode ? timezone : null,
                        enabled: scheduleMode && draft.enabled,
                    });
                    closeEditor();
                });
            }}>
                <fieldset disabled={editorLocked}>
                    <div className="scheduled-tasks-config">
                        <div className="scheduled-tasks-name-row">
                            <label>{label('name')}
                                <input required maxLength={120} value={draft.name} onChange={e => change('name', e.target.value)}/>
                            </label>
                            <div className="scheduled-tasks-config-field">
                                <span>{label('executionMode')}</span>
                                <CustomSelect options={[
                                    {value: 'scheduled', label: label('scheduledMode')},
                                    {value: 'manual', label: label('manualMode')},
                                ]} value={scheduleMode ? 'scheduled' : 'manual'} ariaLabel={label('executionMode')}
                                    onChange={value => setScheduleMode(value === 'scheduled')} disabled={editorLocked} portal/>
                            </div>
                        </div>
                        {scheduleMode && <>
                            <div className="scheduled-tasks-schedule">
                                <label>{label('cron')}
                                    <input className="scheduled-tasks-cron" required maxLength={120} value={draft.cron ?? DEFAULT_CRON}
                                        aria-describedby={`${formId}-cron-hint`}
                                        aria-invalid={scheduleValidated && validation?.valid === false}
                                        onChange={e => change('cron', e.target.value)}/>
                                </label>
                                <div className="scheduled-tasks-config-field">
                                    <span>{label('timezone')}</span>
                                    <CustomSelect options={(zones?.options ?? []).map(zone => ({value: zone, label: zone}))}
                                        value={timezone} onChange={zone => change('timezone', zone)}
                                        ariaLabel={label('timezone')} searchable portal disabled={!zones || editorLocked}/>
                                </div>
                                <div className="scheduled-tasks-enabled">
                                    <span>{label('enabled')}</span>
                                    <ToggleSwitch checked={draft.enabled} label={label('enabled')}
                                        onChange={value => change('enabled', value)}/>
                                </div>
                            </div>
                            <small id={`${formId}-cron-hint`}>{label('cronHint')}</small>
                            {scheduleValidated && validation?.valid === false && <small role="alert">{label('invalidSchedule')}</small>}
                        </>}
                    </div>
                    <details className="scheduled-tasks-packages">
                        <summary>
                            <Package size={16} aria-hidden="true"/>
                            <span id={`${formId}-requirements`}>{label('requirements')}</span>
                            <ChevronDown size={16} className="scheduled-tasks-packages-chevron" aria-hidden="true"/>
                        </summary>
                        <div className="scheduled-tasks-packages-body">
                            <textarea className="scheduled-tasks-requirements" rows={3} maxLength={8192}
                                aria-labelledby={`${formId}-requirements`} aria-describedby={`${formId}-requirements-hint`}
                                placeholder={'packaging==26.4\nhttpx'} spellCheck={false}
                                value={draft.requirements} onChange={e => change('requirements', e.target.value)}/>
                            <small id={`${formId}-requirements-hint`}>{label('requirementsHint')}</small>
                        </div>
                    </details>
                    <div className="scheduled-tasks-toolbar scheduled-tasks-code-header">
                        <span id={`${formId}-python`}>{label('pythonCode')}</span>
                        <button className="settings-save-btn scheduled-tasks-action scheduled-tasks-action--neutral"
                            type="button" disabled={!pythonCode.trim() || formatting} onClick={() => void formatCode()}>
                            <AlignLeft size={15} aria-hidden="true"/>{label(formatting ? 'formatting' : 'formatCode')}
                        </button>
                    </div>
                    <ScheduledPythonEditor value={pythonCode} labelledBy={`${formId}-python`}
                        readOnly={editorLocked} onChange={code => {
                            setFormatError(null);
                            change('python_code', code);
                        }}/>
                    {formatError && <small role="alert">{label(formatError)}</small>}
                    <small className="scheduled-tasks-test-hint">{label('testHint')}</small>
                    <div className="scheduled-tasks-actions scheduled-tasks-run-actions">
                        <button className="settings-save-btn scheduled-tasks-action scheduled-tasks-action--info"
                            type="button" disabled={!draft.python_code.trim()} onClick={() => void testCode(draft.python_code, draft.requirements)}>
                            {testRunning
                                ? <LoaderCircle className="scheduled-tasks-run-spinner" size={15} aria-hidden="true"/>
                                : <FlaskConical size={15} aria-hidden="true"/>}
                            {label(testRunning ? 'running' : 'test')}
                        </button>
                        {selected && <button className="settings-save-btn scheduled-tasks-action scheduled-tasks-action--success"
                            type="button" onClick={() => void perform(async () => {
                                resetTest();
                                setManualRun(null);
                                try {
                                    const result = await scheduledTasks.run(selected);
                                    setManualRun(result.scheduled_at ? {scheduledAt: result.scheduled_at} : 'failed');
                                } catch {
                                    setManualRun('failed');
                                }
                            })}>
                            <Play size={15} aria-hidden="true"/>{label('run')}
                        </button>}
                        {manualStatus && <TaskStatus status={manualStatus} label={label(manualStatus)}/>}
                    </div>
                    {testResultStatus && <section className="scheduled-tasks-output">
                        <div className="scheduled-tasks-toolbar scheduled-tasks-output-header">
                            <h4>{label('testOutput')}</h4>
                            <TaskStatus status={testResultStatus} label={label(testResultStatus)}/>
                        </div>
                        {testErrorSummary ? <>
                            <p className="scheduled-tasks-output-error">{testErrorSummary}</p>
                            <details className="scheduled-tasks-output-details">
                                <summary><ChevronDown size={14} aria-hidden="true"/>{label('testLogDetails')}</summary>
                                <pre>{testOutput}</pre>
                            </details>
                        </> : testOutput && <pre>{testOutput}</pre>}
                        {testTruncated && <small>{label('truncated')}</small>}
                    </section>}
                </fieldset>
                {error && <p role="alert">{label('error')}</p>}
            </form>}
            {!draft && error && <p role="alert">{label('error')}</p>}
            {confirmDelete && selected && <ConfirmModal title={label('deleteTitle')} actionLayout="horizontal" onClose={() => setConfirmDelete(false)}
                options={[{label: t('common:cancel'), value: 'cancel'}, {label: t('common:delete'), value: 'delete', variant: 'danger'}]}
                onSelect={option => {
                    setConfirmDelete(false);
                    if (option === 'delete') void perform(async () => {
                        await scheduledTasks.remove(selected);
                        closeEditor();
                    });
                }}/>}
        </div>
    );
}
