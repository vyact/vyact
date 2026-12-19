import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {api} from '../../services/api';
import {STOCK_DOMAIN_CHANGED, vyvowStock} from '../../services/vyvowStock';
import {saveVyvowToken} from '../../services/vyvow';
import ApiKeyField from '../common/ApiKeyField/ApiKeyField';

export default function VyvowTokenSection() {
    const {t} = useTranslation('settings');
    const [hasToken, setHasToken] = useState<boolean | null>(null);
    const [revision, setRevision] = useState(0);
    const [loadFailed, setLoadFailed] = useState(false);

    useEffect(() => {
        let active = true;
        api.getVyvowTokenStatus().then(status => {
            if (active) setHasToken(status.has_token);
        }).catch(() => { if (active) setLoadFailed(true); });
        return () => { active = false; };
    }, []);

    return <div className="settings-general-section">
        {hasToken === null
            ? <p role="status">{loadFailed ? t('vyvow.loadFailed') : t('common:loading')}</p>
            : <ApiKeyField compact label={t('vyvow.token')} hasKey={hasToken} keyPreview=""
                placeholderEmpty={t('vyvow.placeholder')} allowRemoval
                onSave={async token => {
                    const status = await saveVyvowToken(token);
                    setHasToken(status.has_token);
                    setRevision(value => value + 1);
                }}/>}
        {hasToken && <StockDomain key={revision}/>}
    </div>;
}

function StockDomain() {
    const {t} = useTranslation('main');
    const [origin, setOrigin] = useState('');
    const [saved, setSaved] = useState('');
    const [pending, setPending] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        const load = new AbortController();
        vyvowStock.settings(load.signal).then(connection => {
            if (load.signal.aborted) return;
            setOrigin(connection.origin || 'https://api.vyvow.com');
            if (connection.confirmed) setSaved(connection.origin);
        }).catch(() => { if (!load.signal.aborted) setError('failed'); })
            .finally(() => { if (!load.signal.aborted) setPending(false); });
        return () => load.abort();
    }, []);
    const save = async () => {
        setPending(true);
        try {
            const connection = await vyvowStock.save(origin.trim(), new AbortController().signal);
            setOrigin(connection.origin);
            setSaved(connection.origin);
            window.dispatchEvent(new Event(STOCK_DOMAIN_CHANGED));
        } catch (reason) {
            setError(reason instanceof Error && reason.message === '422' ? 'invalid' : 'failed');
        } finally {
            setPending(false);
        }
    };
    return <div className="vyvow-domain">
        <label htmlFor="vyvow-domain">{t('stockAnalysis.connection.origin')}</label>
        <input id="vyvow-domain" type="url" autoComplete="off" spellCheck={false} disabled={pending}
            value={origin} onChange={event => {setOrigin(event.target.value); setError('');}}/>
        <button type="button" className="modal-action-submit" disabled={pending || !origin.trim() || origin === saved}
            onClick={save}>{saved && origin === saved ? t('settings:vyvow.saved') : t('common:save')}</button>
        {error && <span role="alert">{t(`stockAnalysis.connection.${error}`)}</span>}
    </div>;
}
