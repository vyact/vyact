import {useRef, useState} from 'react';
import {Check, ShieldAlert, UserRoundCheck, X} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {api} from '../../services/api';
import type {ToolApprovalRequest} from '../../types';
import {formatApiErrorForUser} from '../../utils/apiError';
import {toast} from '../common/ToastNotifications/ToastNotifications';
import './InlineToolApproval.css';

const MULTILINE_ARGUMENT_KEYS = new Set(['content', 'patch', 'old_string', 'new_string']);
const ARGUMENT_PRIORITY = [
    'folder_id', 'path', 'file_path', 'filename', 'source', 'destination',
    'working_directory', 'task', 'check', 'pattern', 'query',
    'old_string', 'new_string', 'patch', 'content',
];

function formatArgumentValue(value: unknown): string {
    if (typeof value === 'string') return value || '—';
    if (value === null || value === undefined) return '—';
    if (typeof value === 'object') return JSON.stringify(value, null, 2);
    return String(value);
}

function orderedArguments(args: Record<string, unknown>): Array<[string, unknown]> {
    const priorityByKey = new Map(ARGUMENT_PRIORITY.map((key, index) => [key, index]));
    return Object.entries(args).sort(([leftKey], [rightKey]) => {
        const leftPriority = priorityByKey.get(leftKey) ?? ARGUMENT_PRIORITY.length;
        const rightPriority = priorityByKey.get(rightKey) ?? ARGUMENT_PRIORITY.length;
        return leftPriority - rightPriority;
    });
}

const InlineToolApproval = ({request}: {request: ToolApprovalRequest}) => {
    const {t} = useTranslation('main');
    const [answer, setAnswer] = useState('');
    const [remember, setRemember] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [resolved, setResolved] = useState(false);
    const inFlight = useRef(false);

    const resolve = async (approved: boolean, answer = '') => {
        if (inFlight.current) return;
        inFlight.current = true;
        setSubmitting(true);
        try {
            await api.resolveToolApproval(request.id, approved, answer, approved && remember);
            setResolved(true);
        } catch (error) {
            toast.error(formatApiErrorForUser(error));
            inFlight.current = false;
            setSubmitting(false);
        }
    };

    if (resolved) return null;

    const isBrowserUserAction = request.name.split('__').slice(-1)[0] === 'browser_wait_for_user';
    const isBrowserQuestion = request.name.split('__').slice(-1)[0] === 'browser_ask_user';
    const action = typeof request.args.action === 'string' ? request.args.action : 'other';
    const instructions = typeof request.args.instructions === 'string' ? request.args.instructions : '';
    const question = typeof request.args.question === 'string' ? request.args.question : '';
    const options = Array.isArray(request.args.options) ? request.args.options.filter((item): item is string => typeof item === 'string') : [];
    const isBrowserInteraction = isBrowserUserAction || isBrowserQuestion;
    return <div className="inline-tool-approval-cards"><section className={`inline-tool-approval-card${isBrowserInteraction ? ' browser-user-action' : ''}`}>
            <div className="inline-tool-approval-card__icon">{isBrowserInteraction ? <UserRoundCheck size={18}/> : <ShieldAlert size={18}/>}</div>
            <div className="inline-tool-approval-card__content">
                <strong>{t(isBrowserQuestion ? 'approval.browserQuestionTitle' : isBrowserUserAction ? 'approval.browserUserActionTitle' : 'approval.requestTitle')}</strong>
                <span>{isBrowserQuestion ? question : isBrowserUserAction
                    ? t(`approval.browserUserActions.${action}`, {defaultValue: t('approval.browserUserActions.other')})
                    : t('approval.toolRequest', {tool: request.name})}</span>
                {isBrowserUserAction && instructions && <p className="inline-tool-approval-card__instruction">{instructions}</p>}
                {isBrowserQuestion && (options.length > 0
                    ? <div className="inline-tool-approval-card__choices">{options.map(option => <button type="button" key={option} disabled={submitting} onClick={() => resolve(true, option)}>{option}</button>)}</div>
                    : <input className="inline-tool-approval-card__input" value={answer} autoFocus placeholder={t('approval.browserQuestionPlaceholder')} onChange={event => setAnswer(event.target.value)} disabled={submitting} onKeyDown={event => { if (event.key === 'Enter' && answer.trim()) void resolve(true, answer); }}/>) }
                {!isBrowserInteraction && <dl className="inline-tool-approval-card__arguments">
                    {orderedArguments(request.args).map(([key, value]) => {
                        const formattedValue = formatArgumentValue(value);
                        const multiline = MULTILINE_ARGUMENT_KEYS.has(key) || formattedValue.includes('\n');
                        return <div className={multiline ? 'multiline' : ''} key={key}>
                            <dt>{t(`approval.argumentLabels.${key}`, {defaultValue: key})}</dt>
                            <dd>{multiline
                                ? <pre>{formattedValue}</pre>
                                : <code>{formattedValue}</code>}
                            </dd>
                        </div>;
                    })}
                </dl>}
                {request.canRemember && <label className="inline-tool-approval-card__remember">
                    <input type="checkbox" checked={remember} disabled={submitting}
                           onChange={event => setRemember(event.target.checked)}/>
                    <div>
                        <strong>{t('approval.rememberCall')}</strong>
                        <small>{t('approval.rememberCallDescription')}</small>
                    </div>
                </label>}
            </div>
            <div className="inline-tool-approval-card__actions">
                <button type="button" disabled={submitting} onClick={() => resolve(false)}>
                    <X size={15}/>{t(isBrowserInteraction ? 'approval.stopBrowserTask' : 'approval.reject')}
                </button>
                {!isBrowserQuestion && <button type="button" className="approve" disabled={submitting} onClick={() => resolve(true)}>
                    <Check size={15}/>{t(isBrowserUserAction ? 'approval.continueBrowserTask' : 'approval.approve')}</button>}
                {isBrowserQuestion && options.length === 0 && <button type="button" className="approve" disabled={submitting || !answer.trim()} onClick={() => resolve(true, answer)}>
                    <Check size={15}/>{t('approval.submitBrowserAnswer')}</button>}
            </div>
        </section></div>;
};

export default InlineToolApproval;
