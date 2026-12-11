import {useEffect, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {api} from '../../services/api';
import {formatApiErrorForUser} from '../../utils/apiError';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';

export default function McpRememberedApprovals({serverId}: {serverId: string}) {
    const {t} = useTranslation('settings');
    const [count, setCount] = useState(0);
    const [confirming, setConfirming] = useState(false);
    const [clearing, setClearing] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        api.getMcpRememberedApprovals(serverId).then(({count}) => {
            if (active) setCount(count);
        }).catch(error => {
            if (active) setError(formatApiErrorForUser(error));
        });
        return () => { active = false; };
    }, [serverId]);

    const clearApprovals = async () => {
        setClearing(true);
        setError('');
        try {
            await api.clearMcpRememberedApprovals(serverId);
            setCount(0);
        } catch (error) {
            setError(formatApiErrorForUser(error));
        } finally {
            setClearing(false);
            setConfirming(false);
        }
    };

    return <>
        {count > 0 && <div>
            <button type="button" className="mcp-icon-btn mcp-danger" onClick={() => setConfirming(true)}>
                {t('mcp.clearRememberedApprovals', {count})}
            </button>
        </div>}
        {error && <div className="mcp-err" role="alert">{error}</div>}
        {confirming && <ConfirmModal
            title={t('mcp.clearRememberedApprovals', {count})}
            description={t('mcp.clearRememberedApprovalsDescription')}
            actionLayout="horizontal"
            loading={clearing}
            loadingValue="clear"
            options={[
                {label: t('mcp.cancel'), value: 'cancel'},
                {label: t('mcp.delete'), value: 'clear', variant: 'danger'},
            ]}
            onClose={() => setConfirming(false)}
            onSelect={value => {
                if (value === 'clear') void clearApprovals();
                else setConfirming(false);
            }}
        />}
    </>;
}
