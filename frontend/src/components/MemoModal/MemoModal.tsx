import React, { useEffect, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Ellipsis, FileText, LoaderCircle, Pencil, Plus, Search, SquarePen, Trash2, X } from 'lucide-react';

import { getTopmostModalOverlay } from '../common/ModalOverlay/modalStack';
import { toast } from '../common/ToastNotifications/ToastNotifications';
import { api } from '../../services/api';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import ActionMenu from '../common/ActionMenu/ActionMenu';
import KnowledgeCollectionAttachSelect from '../KnowledgeCollectionsModal/KnowledgeCollectionAttachSelect';
import './MemoModal.css';
import { MemoViewer } from './MemoViewer';
import type { MemoEditorState } from './MemoEditor';
import LazyMemoEditor from './LazyMemoEditor';

interface Memo {
    id: string;
    title: string;
    content: string;
    updated_at: string;
}

interface MemoModalProps {
    onClose: () => void;
    initialMemoId?: string;
}

const MemoModal: React.FC<MemoModalProps> = ({ onClose, initialMemoId }) => {
    const { t, i18n } = useTranslation('main');
    const [memos, setMemos] = useState<Memo[]>([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [deleteConfirm, setDeleteConfirm] = useState<{ id: string; title: string } | null>(null);
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [memoActionsId, setMemoActionsId] = useState<string | null>(null);
    const memoEditorState = React.useRef<MemoEditorState | null>(null);
    const [pendingNavigation, setPendingNavigation] = useState<(() => void | Promise<void>) | null>(null);
    const navigationBusyRef = React.useRef(false);
    const [navigationBusy, setNavigationBusy] = useState(false);
    const [editingId, setEditingId] = useState<string | null>(null); // null = 새 메모
    const [editingHtml, setEditingHtml] = useState('');
    const [isEditing, setIsEditing] = useState(false);
    const [loading, setLoading] = useState(true);
    const memoLoadSequenceRef = React.useRef(0);
    const editingIdRef = React.useRef<string | null>(null);
    const draftMemoIdRef = React.useRef<string | null>(null);
    const draftMemoCreationRef = React.useRef<Promise<string> | null>(null);

    const memoNeedle = searchQuery.trim().normalize('NFC').toLowerCase();
    const filteredMemos = memoNeedle
        ? memos.filter(m =>
            m.title?.normalize('NFC').toLowerCase().includes(memoNeedle) ||
            m.content?.normalize('NFC').toLowerCase().includes(memoNeedle)
        )
        : memos;

    const loadMemos = useCallback(async (showLoading = true) => {
        const requestSequence = ++memoLoadSequenceRef.current;
        if (showLoading) setLoading(true);
        try {
            const res = await api.listMemos();
            if (requestSequence === memoLoadSequenceRef.current) {
                setMemos(res.memos || []);
            }
        } catch {
            if (requestSequence === memoLoadSequenceRef.current) {
                setMemos([]);
            }
        } finally {
            if (showLoading && requestSequence === memoLoadSequenceRef.current) {
                setLoading(false);
            }
        }
    }, []);

    useEffect(() => {
        loadMemos();
    }, [loadMemos]);

    // 외부에서 특정 메모 ID로 열린 경우 자동 선택
    useEffect(() => {
        if (initialMemoId) setSelectedId(initialMemoId);
    }, [initialMemoId]);

    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            const topmost = getTopmostModalOverlay();
            if (topmost && !topmost.classList.contains('memo-modal-overlay')) return;
            if (deleteConfirm) {
                e.preventDefault();
                e.stopImmediatePropagation();
                setDeleteConfirm(null);
                return;
            }
            if (isEditing) {
                // 포커스가 툴바·사이드바로 옮겨져도 전역 Esc 핸들러가 편집 모달을 닫지 못하게 한다.
                e.preventDefault();
                e.stopImmediatePropagation();
                return;
            }
            if (!isEditing) {
                onClose();
            }
        };
        window.addEventListener('keydown', handler, true);
        return () => window.removeEventListener('keydown', handler, true);
    }, [deleteConfirm, isEditing, onClose]);

    const handleNew = () => {
        setIsEditing(false); // 기존 편집 취소
        setEditingId(null);
        editingIdRef.current = null;
        draftMemoIdRef.current = null;
        draftMemoCreationRef.current = null;
        setEditingHtml('');
        setSelectedId(null);
        setTimeout(() => setIsEditing(true), 0);
    };

    const handleEdit = async (id: string) => {
        setIsEditing(false); // 기존 편집 취소
        const memo = await api.getMemo(id);
        setEditingId(id);
        editingIdRef.current = id;
        draftMemoIdRef.current = null;
        draftMemoCreationRef.current = null;
        setEditingHtml(memo.content_html || '');
        setSelectedId(id);
        setTimeout(() => setIsEditing(true), 0);
    };

    const handleSave = async (html: string) => {
        if (!html || html === '<p></p>') return;
        const targetMemoId = editingIdRef.current;
        if (targetMemoId) {
            await api.updateMemo(targetMemoId, html);
            setSelectedId(targetMemoId);
        } else {
            const res = await api.createMemo(html);
            if (res?.id) setSelectedId(res.id);
        }
        editingIdRef.current = null;
        draftMemoIdRef.current = null;
        draftMemoCreationRef.current = null;
        setEditingId(null);
        setIsEditing(false);
        await loadMemos(false);
    };

    const ensureMemoId = useCallback(async () => {
        if (editingIdRef.current) return editingIdRef.current;
        if (!draftMemoCreationRef.current) {
            draftMemoCreationRef.current = (async () => {
                const result = await api.createMemo('<p></p>');
                if (!result?.id) throw new Error(t('localOperationErrors.memoPrepareFailed'));
                editingIdRef.current = result.id;
                draftMemoIdRef.current = result.id;
                setEditingId(result.id);
                setSelectedId(result.id);
                return result.id;
            })();
        }
        try {
            return await draftMemoCreationRef.current;
        } catch (error) {
            draftMemoCreationRef.current = null;
            throw error;
        }
    }, [t]);

    const handleCancelEdit = useCallback(async () => {
        const draftMemoId = draftMemoIdRef.current;
        if (draftMemoId) {
            await api.deleteMemo(draftMemoId);
            if (selectedId === draftMemoId) setSelectedId(null);
            draftMemoIdRef.current = null;
            editingIdRef.current = null;
            draftMemoCreationRef.current = null;
        } else if (editingIdRef.current) {
            await api.cleanupMemoAttachments(editingIdRef.current, editingHtml);
        }
        setIsEditing(false);
        setEditingId(null);
        await loadMemos(false);
    }, [editingHtml, loadMemos, selectedId]);

    const requestMemoNavigation = (navigate: () => void | Promise<void>) => {
        if (navigationBusyRef.current || memoEditorState.current?.busy()) return;
        if (isEditing && memoEditorState.current?.dirty()) {
            setPendingNavigation(() => navigate);
            return;
        }
        void finishMemoNavigation(navigate, false);
    };
    const finishMemoNavigation = async (navigate: () => void | Promise<void>, save: boolean) => {
        if (navigationBusyRef.current || memoEditorState.current?.busy()) return;
        navigationBusyRef.current = true;
        setNavigationBusy(true);
        try {
            if (isEditing) {
                if (save) {
                    const html = memoEditorState.current?.html() || '';
                    if (!html || html === '<p></p>') { setPendingNavigation(null); return; }
                    await handleSave(html);
                } else await handleCancelEdit();
            }
            await navigate();
            setPendingNavigation(null);
        } catch (error) {
            toast.error(error instanceof Error ? error.message : t('localOperationErrors.memoPrepareFailed'));
        } finally { navigationBusyRef.current = false; setNavigationBusy(false); }
    };
    const startNewMemo = () => requestMemoNavigation(handleNew);
    const closeMemoModal = () => requestMemoNavigation(onClose);

    const handleDelete = (id: string, title: string, e: React.MouseEvent) => {
        e.stopPropagation();
        setDeleteConfirm({ id, title });
    };

    const confirmDelete = async () => {
        if (!deleteConfirm) return;
        const { id } = deleteConfirm;
        await api.deleteMemo(id);
        if (selectedId === id) setSelectedId(null);
        if (editingId === id || selectedId === id) {
            setIsEditing(false);
            setEditingId(null);
            editingIdRef.current = null;
            setEditingHtml('');
        }
        setDeleteConfirm(null);
        await loadMemos();
    };

    const formatDate = (iso: string) => {
        if (!iso) return '';
        const d = new Date(iso);
        return d.toLocaleDateString(i18n.language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    };

    return (
        <ModalOverlay className="memo-modal-overlay">
            <div className="memo-modal" style={{ position: 'relative' }} onClick={e => e.stopPropagation()}>
                {loading && (
                    <div className="memo-loading-overlay" role="status" aria-live="polite">
                        <div className="memo-loading-dialog">
                            <LoaderCircle className="memo-loading-spinner" aria-hidden="true" size={28} />
                            <span>{t('memoModal.loading')}</span>
                        </div>
                    </div>
                )}
                {pendingNavigation && <ConfirmModal className="unsaved-changes-dialog" actionLayout="horizontal" title={t('googleWorkspace.unsavedSettings')} description={t('googleWorkspace.unsavedSettingsDescription')} options={[
                    {label: t('googleWorkspace.keepEditing'), value: 'stay'},
                    {label: t('googleWorkspace.discardAndLeave'), value: 'discard'},
                    {label: t('googleWorkspace.saveAndLeave'), value: 'save', variant: 'primary'},
                ]} loading={navigationBusy} loadingValue="save" onClose={() => { if (!navigationBusy) setPendingNavigation(null); }} onSelect={value => {
                    if (value === 'stay') setPendingNavigation(null);
                    else void finishMemoNavigation(pendingNavigation, value === 'save');
                }}/>}
                {deleteConfirm && (
                    <ConfirmModal
                        title={deleteConfirm.title || t('memoModal.untitled')}
                        description={t('memoModal.deleteConfirm')}
                        options={[
                            {label: t('memoModal.cancel'), value: 'cancel'},
                            {label: t('memoModal.delete'), value: 'delete', variant: 'danger'},
                        ]}
                        actionLayout="horizontal"
                        onClose={() => setDeleteConfirm(null)}
                        onSelect={value => {
                            if (value === 'delete') void confirmDelete();
                            else setDeleteConfirm(null);
                        }}
                    />
                )}
                {/* 헤더 */}
                <div className="memo-modal-header">
                    <div className="memo-title-wrap">
                        <FileText className="memo-title-icon" aria-hidden="true" />
                        <span className="memo-title">{t('memoModal.title')}</span>
                        {memos.length > 0 && <span className="memo-count">{memos.length}</span>}
                    </div>
                    <button className="memo-close-btn" onClick={() => { void closeMemoModal(); }} aria-label={t('common:close')}>
                        ×
                    </button>
                </div>

                <div className="memo-modal-body">
                    {/* 사이드바 - 목록 */}
                    <div className="memo-sidebar">
                        <button type="button" className="memo-new-btn" onClick={startNewMemo} disabled={navigationBusy}>{t('memoModal.newMemo')}</button>
                        <div className="memo-search-wrap">
                            <Search className="memo-search-icon" aria-hidden="true" />
                            <input
                                className="memo-search-input"
                                placeholder={t('common:search')}
                                aria-label={t('memoModal.searchPlaceholder')}
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                            />
                            {searchQuery && (
                                <button className="memo-search-clear" onClick={() => setSearchQuery('')} aria-label={t('common:clearSearch')}>
                                    <X aria-hidden="true" />
                                </button>
                            )}
                        </div>
                        {!loading && filteredMemos.length === 0 && (
                            <div className="memo-empty">{searchQuery ? t('memoModal.noSearchResults') : t('memoModal.empty')}</div>
                        )}
                        {filteredMemos.map(memo => (
                            <div
                                key={memo.id}
                                className={`memo-item ${((isEditing ? editingId : selectedId) === memo.id) ? 'selected' : ''} ${isEditing && editingId === memo.id ? 'editing' : ''}`}
                                onClick={() => {
                                    if (isEditing && editingId === memo.id) return;
                                    requestMemoNavigation(() => { setSelectedId(memo.id); setMemoActionsId(null); });
                                }}
                                onDoubleClick={() => {
                                    if (editingId !== memo.id || !isEditing) requestMemoNavigation(() => handleEdit(memo.id));
                                }}
                            >
                                <div className="memo-item-title">{memo.title || t('memoModal.untitled')}</div>
                                <div className="memo-item-meta">
                                    <span>{formatDate(memo.updated_at)}</span>
                                    <span className="memo-row-actions" onClick={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
                                    <button type="button" className="memo-more-btn memo-row-edit" aria-label={t('memoModal.edit')} disabled={navigationBusy || (isEditing && editingId === memo.id)} onClick={() => requestMemoNavigation(() => handleEdit(memo.id))}><Pencil aria-hidden="true"/></button>
                                    <ActionMenu className="memo-actions-menu" isOpen={memoActionsId === memo.id} onOpenChange={open => setMemoActionsId(open ? memo.id : null)} disabled={isEditing} ariaLabel={t('common:more')} triggerClassName="memo-more-btn" menuClassName="memo-actions-popup" trigger={<Ellipsis aria-hidden="true" />}>
                                        <KnowledgeCollectionAttachSelect source={{source_type: 'memo', source_id: memo.id}} onCreateCollection={onClose} onSelectionComplete={() => setMemoActionsId(null)} menuItem/>
                                        <button className="memo-action-menu-item memo-action-menu-item--danger" onClick={(e) => { setMemoActionsId(null); if (!isEditing) handleDelete(memo.id, memo.title, e); }}><Trash2 aria-hidden="true" />{t('memoModal.delete')}</button>
                                    </ActionMenu>
                                    </span>
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* 메인 영역 */}
                    <div className="memo-main">
                        {isEditing ? (
                            <LazyMemoEditor
                                stateRef={memoEditorState}
                                initialHtml={editingHtml}
                                onSave={handleSave}
                                onCancel={() => { void handleCancelEdit(); }}
                                onEnsureMemoId={ensureMemoId}
                            />
                        ) : selectedId ? (
                            <MemoViewer memoId={selectedId} onEdit={() => handleEdit(selectedId)} />
                        ) : (
                            <div className="memo-placeholder">
                                <span className="memo-placeholder-icon" aria-hidden="true">
                                    <SquarePen size={28} strokeWidth={1.65}/>
                                </span>
                                <p>{t('memoModal.selectOrCreate')}</p>
                                <button type="button" className="memo-new-btn" onClick={startNewMemo} disabled={navigationBusy}>
                                    <Plus size={17} aria-hidden="true"/>
                                    {t('memoModal.createMemo')}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </ModalOverlay>
    );
};

export default MemoModal;
