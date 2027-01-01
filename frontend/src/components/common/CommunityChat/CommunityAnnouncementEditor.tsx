import DateInput from '../DateInput/DateInput';
import {useEffect, useId, useRef, useState, type FormEvent} from 'react';
import {useTranslation} from 'react-i18next';
import ModalCloseButton from '../ModalOverlay/ModalCloseButton';
import ModalOverlay from '../ModalOverlay/ModalOverlay';
import './CommunityAnnouncementEditor.css';

const LABEL_KEYS = ['heading', 'title', 'body', 'startsAt', 'endsAt', 'cancel', 'loading', 'required', 'invalidPeriod'] as const;

type AnnouncementDetails = {
    title: string;
    body: string;
    startsAt: string;
    endsAt: string;
};

export type AnnouncementEditorRequest = {
    port: MessagePort;
    labels: Record<typeof LABEL_KEYS[number], string> & Partial<Record<'date' | 'time' | 'edit' | 'save' | 'close', string>>;
    maxTitleLength: number;
    maxBodyLength: number;
    announcement?: AnnouncementDetails;
};

export function readAnnouncementEditorRequest(data: MessageEvent['data'], port: MessagePort): AnnouncementEditorRequest | null {
    const {labels, maxTitleLength, maxBodyLength, announcement} = data;
    if (!labels || !LABEL_KEYS.every(key => typeof labels[key] === 'string')
        || !Number.isSafeInteger(maxTitleLength) || maxTitleLength < 1
        || !Number.isSafeInteger(maxBodyLength) || maxBodyLength < 1) return null;
    if (announcement !== undefined && (!announcement
        || !['title', 'body', 'startsAt', 'endsAt'].every(key => typeof announcement[key] === 'string')
        || ![announcement.startsAt, announcement.endsAt].every(value => Number.isFinite(Date.parse(value)))
        || !['edit', 'save', 'close'].every(key => typeof labels[key] === 'string'))) return null;
    return {port, labels, maxTitleLength, maxBodyLength, announcement};
}

const DEFAULT_ANNOUNCEMENT_TIME = '00:00';

function localDateTime(iso: string) {
    const instant = new Date(iso);
    return new Date(instant.getTime() - instant.getTimezoneOffset() * 60_000).toISOString().split('.')[0];
}

function readForm(form: HTMLFormElement, announcement?: AnnouncementDetails) {
    const fields = new FormData(form);
    const title = String(fields.get('title') ?? '').trim();
    const body = String(fields.get('body') ?? '').trim();
    const startDate = fields.get('startDate');
    const startTime = fields.get('startTime');
    const endDate = fields.get('endDate');
    const endTime = fields.get('endTime');
    const complete = Boolean(title && body && startDate && startTime && endDate && endTime);
    function readDateTime(date: FormDataEntryValue | null, time: FormDataEntryValue | null, original?: string) {
        const value = `${date}T${time}`;
        const local = value.length === 16 ? `${value}:00` : value;
        return new Date(original && localDateTime(original) === local ? original : local);
    }
    return {title, body, complete,
        startsAt: readDateTime(startDate, startTime, announcement?.startsAt),
        endsAt: readDateTime(endDate, endTime, announcement?.endsAt),
    };
}

export default function CommunityAnnouncementEditor({request, onClose}: {
    request: AnnouncementEditorRequest;
    onClose: () => void;
}) {
    const {labels, port, maxTitleLength, maxBodyLength, announcement} = request;
    const {i18n} = useTranslation();
    const dateFormat = new Intl.DateTimeFormat(i18n.language, {dateStyle: 'medium', timeStyle: 'short'});
    const [editing, setEditing] = useState(!announcement);
    const [startDate, startTime] = announcement ? localDateTime(announcement.startsAt).split('T') : ['', DEFAULT_ANNOUNCEMENT_TIME];
    const [endDate, endTime] = announcement ? localDateTime(announcement.endsAt).split('T') : ['', DEFAULT_ANNOUNCEMENT_TIME];
    const headingId = useId();
    const timezoneId = useId();
    const [complete, setComplete] = useState(Boolean(announcement));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const submitting = useRef(false);

    useEffect(() => {
        const receive = ({data}: MessageEvent) => {
            if (data?.type === 'saved' || data?.type === 'created' || data?.type === 'close') {
                port.close();
                onClose();
            } else if (data?.type === 'error' && typeof data.message === 'string') {
                submitting.current = false;
                setBusy(false);
                setError(data.message);
            }
        };
        port.addEventListener('message', receive);
        port.start();
        return () => port.removeEventListener('message', receive);
    }, [port, onClose]);

    function close() {
        if (submitting.current) return;
        port.postMessage({type: 'cancel'});
        port.close();
        onClose();
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (submitting.current) return;
        const {title, body, complete, startsAt, endsAt} = readForm(event.currentTarget, announcement);
        if (!complete) {
            setError(labels.required);
            return;
        }
        if (!(startsAt.getTime() < endsAt.getTime())) {
            setError(labels.invalidPeriod);
            return;
        }
        submitting.current = true;
        setBusy(true);
        setError('');
        port.postMessage({
            type: 'submit', title, body,
            startsAt: startsAt.toISOString(),
            endsAt: endsAt.toISOString(),
        });
    }

    const heading = announcement ? (editing ? labels.edit : announcement.title) : labels.heading;

    return (
        <ModalOverlay aria-labelledby={headingId} onClose={close} closeOnEscape={!busy} captureEscape>
            <section className="community-announcement-editor">
                <header>
                    <h2 id={headingId}>{heading}</h2>
                    <ModalCloseButton aria-label={editing ? labels.cancel : labels.close} onClick={close} disabled={busy}/>
                </header>
                {!editing && announcement ? (
                    <>
                        <p className="community-announcement-body">{announcement.body}</p>
                        <dl className="community-announcement-details">
                            <dt>{labels.startsAt}</dt>
                            <dd>{dateFormat.format(new Date(announcement.startsAt))}</dd>
                            <dt>{labels.endsAt}</dt>
                            <dd>{dateFormat.format(new Date(announcement.endsAt))}</dd>
                        </dl>
                        <footer>
                            <button type="button" onClick={close}>{labels.close}</button>
                            <button type="button" className="community-announcement-primary" autoFocus onClick={() => setEditing(true)}>
                                {labels.edit}
                            </button>
                        </footer>
                    </>
                ) : <form onSubmit={submit} onChange={event => setComplete(readForm(event.currentTarget, announcement).complete)} aria-busy={busy}>
                    <label>
                        {labels.title}
                        <input name="title" defaultValue={announcement?.title} required autoFocus maxLength={maxTitleLength} disabled={busy}/>
                    </label>
                    <label>
                        {labels.body}
                        <textarea name="body" defaultValue={announcement?.body} required rows={11} maxLength={maxBodyLength} disabled={busy}/>
                    </label>
                    <div className="community-announcement-dates">
                        {([['start', labels.startsAt, startDate, startTime], ['end', labels.endsAt, endDate, endTime]] as const).map(([field, label, date, time]) => (
                            <fieldset key={field} aria-describedby={timezoneId}>
                                <legend>{label}</legend>
                                <div className="community-announcement-date-fields">
                                    <DateInput name={`${field}Date`} defaultValue={date} label={typeof labels.date === 'string' ? labels.date : label} required disabled={busy}/>
                                    <input name={`${field}Time`} type="time" aria-label={typeof labels.time === 'string' ? labels.time : label} step={announcement ? 1 : undefined} defaultValue={time} required disabled={busy}/>
                                </div>
                            </fieldset>
                        ))}
                    </div>
                    <small id={timezoneId}>{Intl.DateTimeFormat().resolvedOptions().timeZone}</small>
                    {error && <p className="community-announcement-error" role="alert">{error}</p>}
                    <footer>
                        <button type="button" onClick={close} disabled={busy}>{labels.cancel}</button>
                        <button type="submit" disabled={busy || !complete}>{busy ? labels.loading : (announcement ? labels.save : labels.heading)}</button>
                    </footer>
                </form>}
            </section>
        </ModalOverlay>
    );
}
