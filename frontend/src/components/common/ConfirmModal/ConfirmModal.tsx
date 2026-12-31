import React from 'react';
import {LoaderCircle} from 'lucide-react';
import {formatLocalizedNumber} from '../../../utils/localizedNumber';
import ModalOverlay from '../ModalOverlay/ModalOverlay';
import './ConfirmModal.css';

interface ConfirmModalOption {
    label: string;
    value: string;
    disabled?: boolean;
    variant?: 'default' | 'primary' | 'danger';
}

interface ConfirmModalProps {
    className?: string;
    title: string;
    titlePrefix?: React.ReactNode;
    titleAction?: React.ReactNode;
    description?: string;
    details?: string[];
    children?: React.ReactNode;
    options: ConfirmModalOption[];
    onSelect: (value: string) => void;
    onClose: () => void;
    actionLayout?: 'vertical' | 'horizontal';
    loading?: boolean;
    loadingPlacement?: 'button' | 'above-actions';
    loadingValue?: string;
    loadingLabel?: string;
    loadingProgress?: number;
}

/**
 * 공용 확인/선택 모달.
 * 삭제 확인처럼 단순 예/아니오 뿐 아니라, 여러 선택지 중 하나를 고르는 용도(예: zip 파일 개수 제한 확인)로도 사용.
 */
const ConfirmModal: React.FC<ConfirmModalProps> = ({
    className = '', title, titlePrefix, titleAction, description, details, children, options, onSelect, onClose, actionLayout = 'vertical',
    loading = false, loadingPlacement = 'button', loadingValue, loadingLabel, loadingProgress,
}) => {
    return (
        <ModalOverlay className="confirm-modal-overlay" onClose={loading ? () => undefined : onClose}
                      closeOnBackdrop={!loading} captureEscape>
            <div className={`confirm-modal ${className}`.trim()} onClick={e => e.stopPropagation()}>
                <div className="confirm-modal-title">{titlePrefix}{title}{titleAction}</div>
                {description && <div className="confirm-modal-desc">{description}</div>}
                {!!details?.length && <ul className="confirm-modal-details">
                    {details.map(detail => <li key={detail}>{detail}</li>)}
                </ul>}
                {children}
                {loading && loadingPlacement === 'above-actions' && <div className="confirm-modal-loading-status" role="status">
                    <span>{loadingLabel || title}</span>
                    {loadingProgress === undefined && <div className="confirm-modal-progress-track confirm-modal-progress-indeterminate"
                                                          role="progressbar" aria-label={loadingLabel || title}>
                        <div className="confirm-modal-progress-value"/>
                    </div>}
                </div>}
                {loading && loadingProgress !== undefined && <div className="confirm-modal-progress">
                    <div className="confirm-modal-progress-track" role="progressbar"
                         aria-label={loadingLabel || title} aria-valuemin={0} aria-valuemax={100}
                         aria-valuenow={loadingProgress}>
                        <div className="confirm-modal-progress-value" style={{width: `${loadingProgress}%`}}/>
                    </div>
                    <span className="confirm-modal-progress-label">{formatLocalizedNumber(loadingProgress, 0)}%</span>
                </div>}
                <div className={`confirm-modal-actions ${actionLayout}`}>
                    {options.map(opt => {
                        const isLoadingOption = loading && loadingPlacement === 'button' && opt.value === loadingValue;
                        return (
                        <button
                            key={opt.value}
                            className={`confirm-modal-btn${opt.variant === 'danger' ? ' danger' : opt.variant === 'primary' ? ' primary' : ''}`}
                            onClick={() => onSelect(opt.value)}
                            disabled={loading || opt.disabled}
                        >
                            {isLoadingOption && <LoaderCircle className="confirm-modal-spinner"
                                                              aria-hidden="true" size={16}/>}
                            <span className="confirm-modal-btn-label">
                                {isLoadingOption ? loadingLabel || opt.label : opt.label}
                            </span>
                        </button>
                        );
                    })}
                </div>
            </div>
        </ModalOverlay>
    );
};

export default ConfirmModal;
