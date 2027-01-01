import CalendarDate from '../common/DateInput/CalendarDate';
import {formatLocalizedNumber} from '../../utils/localizedNumber';
import {pastedTextFile} from '../../utils/pastedTextFile';
import React from 'react';
import ImageAttachmentPreview from '../common/ImageAttachmentPreview/ImageAttachmentPreview';
import { Braces, Calculator, FileText, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCodePanel } from '../../contexts/CodePanelContext';
import type { PastedText, FileAttachment } from './useAttachments';

interface AttachmentPreviewProps {
    disabled?: boolean;
    images: File[];
    fileAttachments: FileAttachment[];
    pastedTexts: PastedText[];
    modelType: 'chat' | 'image_gen' | 'image_edit';
    onRemoveImage: (index: number) => void;
    onRemoveFile: (index: number) => void;
    onRemovePastedText: (id: string) => void;
    onImageClick: (index: number) => void;
}

const formatFileSize = (size: number) => {
    if (size < 1024) return `${size} B`;
    if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
    return `${formatLocalizedNumber(size / (1024 * 1024), 1)} MB`;
};

const AttachmentPreview: React.FC<AttachmentPreviewProps> = ({
                                                                 disabled = false, images, fileAttachments, pastedTexts, modelType,
                                                                 onRemoveImage, onRemoveFile, onRemovePastedText, onImageClick,
                                                             }) => {
    const { openPanel } = useCodePanel();
    const { t, i18n } = useTranslation('main');

    if ((images.length === 0 && fileAttachments.length === 0 && pastedTexts.length === 0) || modelType === 'image_gen') return null;

    return (
        <div className="attachment-preview-list">
            {pastedTexts.map(p => (
                <div key={p.id} className="pasted-text-preview">
                    <button type="button"
                        onClick={() => openPanel([pastedTextFile(p)], 0, p.id)}
                        className="pasted-text-preview__content"
                    >
                        <span className="pasted-text-preview__icon">{p.calculation ? <Calculator size={18}/> : <Braces size={18}/>}</span>
                        <span className="pasted-text-preview__copy">
                            <span className="pasted-text-preview__title">{p.label}</span>
                            <span className="pasted-text-preview__meta">
                                {p.calculation?.arrivalTime !== undefined
                                    ? <CalendarDate timestamp={p.calculation.arrivalTime} long/>
                                    : p.calculation?.result ?? <>{t('message.pastedText')} · {t('uiAuditFinal.characterCount', {count: p.content.length.toLocaleString(i18n.resolvedLanguage || i18n.language)})} · {t('attachmentPreview.analysis')}</>}
                            </span>
                        </span>
                    </button>
                    <button type="button" disabled={disabled} className="attachment-remove-btn" onClick={e => { e.stopPropagation(); onRemovePastedText(p.id); }} aria-label={t('sidebar.delete')}>
                        <X size={10}/>
                    </button>
                </div>
            ))}
            {images.map((img, idx) => <ImageAttachmentPreview key={`img-${idx}`} file={img} alt={img.name}
                disabled={disabled} onOpen={() => onImageClick(idx)} onRemove={() => onRemoveImage(idx)}/>)}
            {fileAttachments.map((fa, idx) => (
                <div key={`file-${idx}`} className="file-attachment-preview">
                    <span className="file-attachment-preview__icon" aria-hidden="true">
                        <FileText size={20}/>
                    </span>
                    <span className="file-attachment-preview__copy">
                        <span className="file-attachment-preview__name">
                            {fa.file.name}
                        </span>
                        <span className="file-attachment-preview__meta">
                            {(fa.file.name.split('.').pop() || t('attachmentPreview.analysis')).toUpperCase()}
                            {' · '}
                            {formatFileSize(fa.file.size)}
                        </span>
                    </span>
                    <button type="button" disabled={disabled}
                        className="attachment-remove-btn attachment-remove-btn--file"
                        onClick={() => onRemoveFile(idx)}
                        aria-label={t('sidebar.delete')}
                    >
                        <X size={10}/>
                    </button>
                </div>
            ))}
        </div>
    );
};

export default AttachmentPreview;
