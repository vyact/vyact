import {useEffect, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {scheduledTasks} from '../../../services/scheduledTasks';
import type {ScheduledTask, ScheduledTaskInput} from '../../../services/scheduledTasks';
import ConfirmModal from '../../common/ConfirmModal/ConfirmModal';
import ToggleSwitch from '../../common/ToggleSwitch/ToggleSwitch';
import './ScheduledTasksSection.css';

const NEW_TASK: ScheduledTaskInput = {name: '', cron: '0 9 * * *', enabled: true, python_code: ''};

export default function ScheduledTasksSection() {
    const {t, i18n} = useTranslation('settings');
    const [tasks, setTasks] = useState<ScheduledTask[]>([]);
    const [selected, setSelected] = useState<string | null>(null);
    const [draft, setDraft] = useState<ScheduledTaskInput | null>(null);
    const [preview, setPreview] = useState<string[]>([]);
    const [invalidSchedule, setInvalidSchedule] = useState(false);
    const [error, setError] = useState(false);
    const [busy, setBusy] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [testStatus, setTestStatus] = useState<string | null>(null);
    const [testOutput, setTestOutput] = useState('');
    const [testTruncated, setTestTruncated] = useState(false);
    const testAbort = useRef<AbortController | null>(null);

    const label = (key: string) => t(`scheduledTasks.${key}`);
    const current = tasks.find(task => task.id === selected);
    const running = Boolean(current?.active || current?.manual);
    const cron = draft?.cron;

    useEffect(() => {
        let cancelled = false;
        const refresh = () => {
            void scheduledTasks.list().then(items => {
                if (!cancelled) setTasks(items);
            }).catch(() => {
                if (!cancelled) setError(true);
            });
        };
        refresh();
        const timer = window.setInterval(refresh, 3000);
        return () => {
            cancelled = true;
            window.clearInterval(timer);
            testAbort.current?.abort();
        };
    }, []);

    useEffect(() => {
        if (cron === undefined) return;
        let cancelled = false;
        const timer = window.setTimeout(() => {
            void scheduledTasks.preview(cron).then(dates => {
                if (!cancelled) {
                    setPreview(dates);
                    setInvalidSchedule(false);
                }
            }).catch(() => {
                if (!cancelled) {
                    setPreview([]);
                    setInvalidSchedule(true);
                }
            });
        }, 300);
        return () => {
            cancelled = true;
            window.clearTimeout(timer);
        };
    }, [cron]);

    const resetTest = () => {
        testAbort.current?.abort();
        setTestStatus(null);
        setTestOutput('');
        setTestTruncated(false);
    };

    const select = (task?: ScheduledTask) => {
        resetTest();
        setSelected(task?.id ?? null);
        setDraft(task ? {
            name: task.name, cron: task.cron, enabled: task.enabled, python_code: task.python_code ?? '',
        } : NEW_TASK);
        setPreview([]);
        setInvalidSchedule(false);
        setError(false);
    };

    const closeEditor = () => {
        resetTest();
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
            setTasks(await scheduledTasks.list());
        } catch {
            setError(true);
        } finally {
            setBusy(false);
        }
    };

    const testCode = async (code: string) => {
        resetTest();
        const controller = new AbortController();
        testAbort.current = controller;
        setTestStatus('running');
        try {
            await scheduledTasks.test(code, event => {
                if (controller.signal.aborted) return;
                if (event.output) setTestOutput(output => output + event.output);
                if (event.status) setTestStatus(event.status);
                if (event.truncated) setTestTruncated(true);
            }, controller.signal);
        } catch {
            if (!controller.signal.aborted) setTestStatus('failed');
        }
    };

    const date = (value: string) => new Intl.DateTimeFormat(i18n.language, {
        dateStyle: 'short', timeStyle: 'short',
    }).format(new Date(value));

    return (
        <div className="scheduled-tasks">
            <div className="scheduled-tasks-toolbar">
                <h3>{label('title')}</h3>
                {draft
                    ? <button className="settings-save-btn" type="button" disabled={busy} onClick={closeEditor}>{label('back')}</button>
                    : <button className="settings-save-btn" type="button" onClick={() => select()}>{label('add')}</button>}
            </div>
            {!draft && (
                tasks.length ? <div className="scheduled-tasks-list">
                    {tasks.map(task => <button type="button" key={task.id} onClick={() => select(task)}>
                        <span><strong>{task.name}</strong><code>{task.cron}</code></span>
                        <small>{label(task.active || task.manual ? 'running' : task.enabled ? 'enabled' : 'paused')}</small>
                    </button>)}
                </div> : <p>{label('empty')}</p>
            )}
            {draft && <form onSubmit={event => {
                event.preventDefault();
                void perform(async () => {
                    await scheduledTasks.save(selected, {...draft, name: draft.name.trim()});
                    closeEditor();
                });
            }}>
                <fieldset disabled={busy || running || testStatus === 'running'}>
                    <label>{label('name')}<input required maxLength={120} value={draft.name} onChange={e => change('name', e.target.value)}/></label>
                    <label>{label('cron')}<input required maxLength={120} value={draft.cron} onChange={e => {
                        change('cron', e.target.value);
                        setPreview([]);
                    }}/></label>
                    <small>{label('cronHint')}</small>
                    {invalidSchedule && <p role="alert">{label('invalidSchedule')}</p>}
                    {preview.length > 0 && <div className="scheduled-tasks-preview">
                        <strong>{label('upcoming')}</strong>
                        <ul>{preview.map(value => <li key={value}>{date(value)}</li>)}</ul>
                    </div>}
                    <label>{label('pythonCode')}
                        <textarea className="scheduled-tasks-code" rows={10} required maxLength={65536}
                            spellCheck={false} value={draft.python_code} onChange={e => change('python_code', e.target.value)}/>
                    </label>
                    <small>{label('testHint')}</small>
                    <button className="settings-save-btn scheduled-tasks-test" type="button" disabled={!draft.python_code.trim()}
                        onClick={() => void testCode(draft.python_code)}>{label('test')}</button>
                    {testStatus && <section className="scheduled-tasks-output">
                        <div className="scheduled-tasks-toolbar">
                            <h4>{label('testOutput')}</h4>
                            <span role="status">{label(testStatus)}</span>
                        </div>
                        {testOutput && <pre>{testOutput}</pre>}
                        {testTruncated && <small>{label('truncated')}</small>}
                    </section>}
                    <div className="scheduled-tasks-toolbar">
                        <span>{label('enabled')}</span>
                        <ToggleSwitch checked={draft.enabled} label={label('enabled')} onChange={value => change('enabled', value)}/>
                    </div>
                    <small>{label('catchUp')}</small>
                    <div className="settings-btn-row">
                        <button className="settings-save-btn" type="submit"
                            disabled={!preview.length || !draft.name.trim() || !draft.python_code.trim()}>{t('common:save')}</button>
                        {selected && <>
                            <button className="settings-save-btn" type="button" onClick={() => void perform(async () => {
                                await scheduledTasks.run(selected);
                            })}>{label('run')}</button>
                            <button className="settings-save-btn" type="button" onClick={() => setConfirmDelete(true)}>{t('common:delete')}</button>
                        </>}
                    </div>
                </fieldset>
            </form>}
            {error && <p role="alert">{label('error')}</p>}
            {draft && current && (current.active || current.history.length > 0) && <section className="scheduled-tasks-history">
                <h4>{label('history')}</h4>
                <ul>{(current.active ? [current.active, ...current.history] : current.history).map(run => (
                    <li key={run.id}><span>{label(run.status)}</span>
                        <span>{label('scheduledAt')} {date(run.scheduled_at)}</span>
                        <span>{label('startedAt')} {date(run.started_at)}</span></li>
                ))}</ul>
            </section>}
            {confirmDelete && selected && <ConfirmModal title={label('deleteTitle')} onClose={() => setConfirmDelete(false)}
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
