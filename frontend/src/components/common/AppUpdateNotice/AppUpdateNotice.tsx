import {Download, ExternalLink, RefreshCw, RotateCcw} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import {Tooltip} from '../Tooltip/Tooltip';
import './AppUpdateNotice.css';

interface AppUpdateNoticeProps {
    update: AppUpdateState | null;
    compact?: boolean;
}

export default function AppUpdateNotice({update, compact = false}: AppUpdateNoticeProps) {
    const {t} = useTranslation('main');
    if (!update?.available || !update.latestVersion) return null;

    const isManual = update.updateMode === 'manual';
    const isDownloading = update.status === 'downloading';
    const isDownloaded = update.status === 'downloaded';
    const isInstalling = update.status === 'installing';
    const hasError = update.status === 'error';
    const actionLabel = isManual
        ? t('sidebar.appUpdate.viewRelease')
        : isInstalling
            ? t('sidebar.appUpdate.restarting')
            : isDownloaded
            ? t('sidebar.appUpdate.restartToUpdate')
            : hasError
                ? t('sidebar.appUpdate.retry')
                : isDownloading
                    ? t('sidebar.appUpdate.downloading', {progress: update.progress ?? 0})
                    : t('sidebar.appUpdate.download');
    const disabled = update.status === 'checking' || isDownloading || isInstalling;
    const ActionIcon = isManual
        ? (compact ? Download : ExternalLink)
        : isDownloaded || isInstalling ? RotateCcw : hasError ? RefreshCw : Download;

    const handleClick = () => {
        if (isManual) {
            if (update.releaseUrl) void window.ragAPI?.openExternal?.(update.releaseUrl);
            return;
        }
        if (isDownloaded) {
            void window.ragAPI?.installAppUpdate?.();
            return;
        }
        void window.ragAPI?.downloadAppUpdate?.();
    };

    const progressBar = isDownloading && (
        <span className="app-update-progress" aria-hidden="true">
            <span style={{width: `${Math.max(0, Math.min(100, update.progress ?? 0))}%`}}/>
        </span>
    );

    const noticeTitle = t('sidebar.appUpdate.title');
    const noticeDetail = hasError
        ? t('sidebar.appUpdate.failed')
        : t('sidebar.appUpdate.version', {version: update.latestVersion});

    if (compact) {
        const versionLabel = t('sidebar.appUpdate.available', {version: update.latestVersion});
        const label = `${versionLabel} · ${actionLabel}`;
        return (
            <Tooltip
                content={
                    <span className="app-update-tooltip">
                        <strong>{noticeTitle}</strong>
                        <span className="app-update-tooltip-detail">{noticeDetail}</span>
                        {!isManual && <span className="app-update-tooltip-action">
                            <ActionIcon size={12} aria-hidden="true"/>
                            {actionLabel}
                        </span>}
                    </span>
                }
                placement="below" align="start" multiline interactive={false}
            >
                <button type="button" className="titlebar-btn titlebar-app-update"
                        onClick={handleClick} disabled={disabled} aria-label={label}>
                    <ActionIcon size={15} aria-hidden="true"/>
                    {progressBar}
                </button>
            </Tooltip>
        );
    }

    return (
        <section className="sidebar-app-update" aria-label={t('sidebar.appUpdate.available', {version: update.latestVersion})}>
            <div className="sidebar-app-update-copy">
                <Download size={16} aria-hidden="true"/>
                <span>
                    <strong>{noticeTitle}</strong>
                    <small>{noticeDetail}</small>
                </span>
            </div>
            {progressBar}
            <button type="button" onClick={handleClick} disabled={disabled}>
                <ActionIcon size={14} aria-hidden="true"/>
                {actionLabel}
            </button>
        </section>
    );
}
