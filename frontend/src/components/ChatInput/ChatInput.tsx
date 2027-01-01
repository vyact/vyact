import ImageConversionStatus from '../common/ImageConversionStatus';
import {CHAT_DRAFT_EVENT, type ChatDraft} from '../../utils/chatDraft';
import {WEALTH_LAB_CHAT_DRAFT_EVENT} from '../CalcStudio/chatExport';
import {getCustomMcpName} from '../../utils/mcpDisplayName';
import React, {KeyboardEvent, useEffect, useLayoutEffect, useCallback, useRef, useState} from 'react';
import ImageViewer from '../ImageViewer/ImageViewer';
import type {ArticleAttachment, KnowledgeCollection} from '../../types';
import {api} from '../../services/api';
import {Check, Database, FileText, Settings, Paperclip, WandSparkles, Wrench, X} from 'lucide-react';
import {useTranslation} from 'react-i18next';

import {useAttachments} from './useAttachments';
import type {FileAttachment} from './useAttachments';
import {useSlashCommand} from './useSlashCommand';
import AttachmentPreview from './AttachmentPreview';
import ArticleList from './ArticleList';
import InputMenu from './InputMenu';
import CodeInputBlock, {formatCodeInput, parseFencedCodeInput, removeCodeBlockTrigger} from './CodeInputBlock';
import type {CodeInputValue} from './CodeInputBlock';
import McpMenu from './McpMenu';
import McpMentionMenu, {MentionMcpServer} from './McpMentionMenu';
import CustomSelect from '../CustomSelect/CustomSelect';
import type {SelectOption} from '../CustomSelect/CustomSelect';
import CommandModal from './CommandModal';
import {KNOWLEDGE_COLLECTIONS_UPDATED_EVENT, OPEN_KNOWLEDGE_COLLECTIONS_MODAL_EVENT, TEXTAREA_MAX_HEIGHT} from '../../constants/ui';
import {getCachedKnowledgeCollections, updateCachedKnowledgeCollections} from '../../services/knowledgeCollectionsCache';
import type {GoogleCalendarSelection} from '../../types/googleWorkspace';

import './ChatInput.css';
import {usePanelManager} from '../../contexts/PanelManagerContext';
import {findPluginCommand, openPluginModal} from '../../plugins/registry';
import {usePluginExtensions} from '../../plugins/usePluginExtensions';
import KnowledgeCollectionsModal from '../KnowledgeCollectionsModal/KnowledgeCollectionsModal';
import ApprovalControl from './ApprovalControl';
import Gov24DataModal from '../Gov24DataModal';
import VoiceChatTab from '../VoiceChatModal/VoiceChatTab';
import {
    EXTERNAL_DOCUMENT_SELECTIONS_UPDATED_EVENT,
    getExternalDocumentSelections,
    toggleExternalDocumentSelection,
    updateExternalDocumentSelections,
} from '../../services/externalDocumentSelections';
import type {ExternalDocumentSelection} from '../../services/externalDocumentSelections';

const EXTERNAL_DATA_SOURCES = [
    {id: 'kr.gov24', nameKey: 'gov24', hasCollector: true},
    {id: 'kr.biz_support', nameKey: 'bizSupport', hasCollector: true},
    {id: 'kr.k_startup', nameKey: 'kStartup', hasCollector: true},
    {id: 'kr.housing', nameKey: 'housing', hasCollector: true},
    {id: 'kr.lh_lease_complex', nameKey: 'lhLeaseComplex', hasCollector: true},
    {id: 'kr.lh_lease_notice', nameKey: 'lhLeaseNotice', hasCollector: true},
] as const;

type ExternalDataSource = (typeof EXTERNAL_DATA_SOURCES)[number];

interface ChatInputProps {
    onSend: (message: string, images?: File[], fileAttachments?: FileAttachment[], selectedMcpIds?: string[], knowledgeCollectionIds?: string[], externalResourceIds?: string[], externalDocumentSelections?: ExternalDocumentSelection[]) => void | Promise<boolean>;
    onStop?: () => void;
    disabled?: boolean;        // 전송 버튼만 막음 (입력은 허용)
    isImageMode?: boolean;
    selectedModel?: string;
    isLocalModel?: boolean;
    supportsImageInput?: boolean;
    supportsAudioInput?: boolean;
    modelType?: 'chat' | 'image_gen' | 'image_edit';
    isModelLoading?: boolean;
    loadingModel?: string;
    isDecisionModelUnloading?: boolean;
    focusTrigger?: number;
    resetTrigger?: number;
    externalDragging?: boolean;
    externalDropFiles?: File[];
    onExternalDropHandled?: () => void;
    articles?: ArticleAttachment[];
    onArticleRemove?: (url: string) => void;
    onArticleRemoveAll?: () => void;
    onOpenVoiceChat?: () => void;
    onOpenVoiceAssistant?: () => void;
    voiceAssistantActive?: boolean;
    onCloseVoiceAssistant?: () => void;
    systemPrompts?: { id: string; title: string; content: string }[];
    onSystemPromptSelect?: (promptId: string | null) => void;
    onOpenPdfModal?: () => void;
    onOpenDocumentModal?: () => void;
    onOpenShortcuts?: () => void;
    onOpenSupport?: () => void;
    onOpenMemo?: () => void;
    onOpenQuickMemo?: () => void;
    onOpenGoogleWorkspace?: (messageId?: string, calendarSelection?: GoogleCalendarSelection, accountId?: string) => void;
    onToggleGoogleWorkspace?: () => void;
    googleWorkspaceOpen?: boolean;
    activePromptTitle?: string | null;
    selectedPromptId?: string | null;
    onOpenSystemPromptSettings?: () => void;
}

const ChatInput: React.FC<ChatInputProps> = ({
                                                 onSend,
                                                 onStop,
                                                 disabled = false,
                                                 isImageMode = false,
                                                 selectedModel = '',
                                                 isLocalModel = false,
                                                 supportsImageInput = true,
                                                 supportsAudioInput = true,
                                                 modelType = 'chat',
                                                 isModelLoading = false, loadingModel = '', isDecisionModelUnloading = false,
                                                 focusTrigger = 0,
                                                 resetTrigger = 0,
                                                 externalDragging = false,
                                                 externalDropFiles = [],
                                                 onExternalDropHandled,
                                                 articles = [],
                                                 onArticleRemove,
                                                 onArticleRemoveAll,
                                                 onOpenVoiceChat, onOpenVoiceAssistant,
                                                 voiceAssistantActive = false, onCloseVoiceAssistant,
                                                 systemPrompts = [],
                                                 onSystemPromptSelect,
                                                 onOpenPdfModal,
                                                 onOpenDocumentModal,
                                                 onOpenShortcuts,
                                                 onOpenSupport,
                                                 onOpenMemo,
                                                 onOpenQuickMemo,
                                                 onOpenGoogleWorkspace,
                                                 onToggleGoogleWorkspace,
                                                 googleWorkspaceOpen = false,
                                                 activePromptTitle,
                                                 selectedPromptId = null,
                                                 onOpenSystemPromptSettings,
                                             }) => {
    const {t, i18n} = useTranslation(['main', 'settings']);
    const panels = usePanelManager();
    const {sidePanels} = usePluginExtensions();
    const [value, setValue] = useState('');
    const [codeInput, setCodeInput] = useState<CodeInputValue | null>(null);
    const [showCommandModal, setShowCommandModal] = useState(false);
    const [previewIndex, setPreviewIndex] = useState<number | null>(null);
    const promptSuggestionsRef = useRef<HTMLDivElement | null>(null);
    const slashSuggestionsRef = useRef<HTMLDivElement | null>(null);
    const shouldScrollSlashSuggestionRef = useRef(false);
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    const [selectedMcps, setSelectedMcps] = useState<MentionMcpServer[]>([]);
    const [mcpMentionQuery, setMcpMentionQuery] = useState<string | null>(null);
    const [mcpMentionIndex, setMcpMentionIndex] = useState(0);
    const [visibleMcpServers, setVisibleMcpServers] = useState<MentionMcpServer[]>([]);
    const [knowledgeCollections, setKnowledgeCollections] = useState<KnowledgeCollection[]>(getCachedKnowledgeCollections);
    const [selectedKnowledgeCollectionIds, setSelectedKnowledgeCollectionIds] = useState<string[]>([]);
    const [knowledgeSourceTab, setKnowledgeSourceTab] = useState<'collections' | 'external'>('collections');
    const [selectedExternalResourceIds, setSelectedExternalResourceIds] = useState<string[]>([]);
    const [selectedExternalDocuments, setSelectedExternalDocuments] = useState<ExternalDocumentSelection[]>(getExternalDocumentSelections);
    const [enabledExternalSources, setEnabledExternalSources] = useState<ExternalDataSource[]>([]);
    const [externalDocumentCounts, setExternalDocumentCounts] = useState<Record<string, number>>({});
    const [showKnowledgeCollectionsModal, setShowKnowledgeCollectionsModal] = useState(false);
    const [showGov24DataModal, setShowGov24DataModal] = useState(false);
    const [browseExternalSource, setBrowseExternalSource] = useState<ExternalDataSource>(EXTERNAL_DATA_SOURCES[0]);
    const [browseAllExternalSources, setBrowseAllExternalSources] = useState(false);
    const isKoreanLanguage = (i18n.resolvedLanguage || i18n.language).split('-')[0] === 'ko';

    useEffect(() => {
        if (isKoreanLanguage) return;
        setKnowledgeSourceTab('collections');
        setSelectedExternalResourceIds([]);
        updateExternalDocumentSelections(() => []);
        setSelectedExternalDocuments([]);
        setShowGov24DataModal(false);
    }, [isKoreanLanguage]);

    useEffect(() => {
        const refresh = () => setKnowledgeCollections(getCachedKnowledgeCollections());
        window.addEventListener(KNOWLEDGE_COLLECTIONS_UPDATED_EVENT, refresh);
        return () => window.removeEventListener(KNOWLEDGE_COLLECTIONS_UPDATED_EVENT, refresh);
    }, []);
    useEffect(() => {
        const refresh = () => setSelectedExternalDocuments(getExternalDocumentSelections());
        window.addEventListener(EXTERNAL_DOCUMENT_SELECTIONS_UPDATED_EVENT, refresh);
        return () => window.removeEventListener(EXTERNAL_DOCUMENT_SELECTIONS_UPDATED_EVENT, refresh);
    }, []);
    const refreshExternalResources = () => {
        void api.getExternalDataBootstrap().then(({connections, statuses}) => {
            const enabledSources = EXTERNAL_DATA_SOURCES.filter(source =>
                connections[source.id]?.enabled ?? source.id === 'kr.gov24',
            );
            setEnabledExternalSources(enabledSources);
            setExternalDocumentCounts(Object.fromEntries(enabledSources.map(source => [
                source.id,
                statuses[source.id]?.document_count || 0,
            ])));
        }).catch(() => {
            setEnabledExternalSources([]);
            setExternalDocumentCounts({});
        });
    };
    useEffect(() => {
        const openCollectionManager = () => setShowKnowledgeCollectionsModal(true);
        window.addEventListener(OPEN_KNOWLEDGE_COLLECTIONS_MODAL_EVENT, openCollectionManager);
        return () => window.removeEventListener(OPEN_KNOWLEDGE_COLLECTIONS_MODAL_EVENT, openCollectionManager);
    }, []);
    useEffect(() => {
        const openNotificationItem = (event: Event) => {
            const detail = (event as CustomEvent).detail;
            if (detail?.type === 'google_mail') {
                onOpenGoogleWorkspace?.(detail.sourceId, undefined, detail.accountId);
            } else if (detail?.type === 'google_calendar') {
                onOpenGoogleWorkspace?.(undefined, {
                    eventId: detail.eventId,
                    startAt: detail.startAt,
                    requestId: detail.requestId,
                }, detail.accountId);
            }
        };
        window.addEventListener('vyact:notification-selected', openNotificationItem);
        return () => window.removeEventListener('vyact:notification-selected', openNotificationItem);
    }, [onOpenGoogleWorkspace]);

    // ── hooks ─────────────────────────────────────────────────────
    const attach = useAttachments(modelType, externalDropFiles, onExternalDropHandled, resetTrigger, supportsImageInput, supportsAudioInput);
    const autocompleteRange = useRef<{start: number; end: number} | null>(null);
    const removeAutocompleteToken = () => {
        const range = autocompleteRange.current;
        if (!range) return;
        setValue(current => current.slice(0, range.start) + current.slice(range.end));
        autocompleteRange.current = null;
        requestAnimationFrame(() => {
            textareaRef.current?.focus();
            textareaRef.current?.setSelectionRange(range.start, range.start);
        });
    };
    const selectMention = (server: MentionMcpServer) => {
        setSelectedMcps(current => current.some(item => item.id === server.id) ? current : [...current, server]);
        removeAutocompleteToken();
        setMcpMentionQuery(null);
    };
    const slash = useSlashCommand([], undefined, setValue);
    const {clearSuggestions} = slash;
    const hasAutocompleteSuggestions = mcpMentionQuery !== null || slash.slashSuggestions.length > 0;

    useEffect(() => {
        if (!hasAutocompleteSuggestions) return;

        const closeAutocompleteOnOutsidePointer = (event: PointerEvent) => {
            const target = event.target as Node;
            if (
                textareaRef.current?.contains(target)
                || promptSuggestionsRef.current?.contains(target)
                || slashSuggestionsRef.current?.contains(target)
            ) {
                return;
            }
            slash.clearSuggestions(); setMcpMentionQuery(null);
        };
        const closeAutocompleteOnEscape = (event: globalThis.KeyboardEvent) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            slash.clearSuggestions(); setMcpMentionQuery(null);
        };

        document.addEventListener('pointerdown', closeAutocompleteOnOutsidePointer);
        window.addEventListener('keydown', closeAutocompleteOnEscape);
        return () => {
            document.removeEventListener('pointerdown', closeAutocompleteOnOutsidePointer);
            window.removeEventListener('keydown', closeAutocompleteOnEscape);
        };
    }, [hasAutocompleteSuggestions, slash]);

    useEffect(() => {
        if (!shouldScrollSlashSuggestionRef.current) return;
        shouldScrollSlashSuggestionRef.current = false;
        const selectedItem = slashSuggestionsRef.current?.children[slash.selectedSuggestion] as HTMLElement | undefined;
        selectedItem?.scrollIntoView({block: 'nearest'});
    }, [slash.selectedSuggestion]);

    useEffect(() => {
        const appendWealthLabDraft = (event: Event) => {
            const text = (event as CustomEvent<{text: string}>).detail?.text;
            if (typeof text !== 'string' || !text.trim()) return;
            attach.addPastedText(text, t('calcStudio.title'));
            setValue(previous => previous.trim() ? previous : t('calcStudio.defaultQuestion'));
            textareaRef.current?.focus();
        };
        window.addEventListener(WEALTH_LAB_CHAT_DRAFT_EVENT, appendWealthLabDraft);
        return () => window.removeEventListener(WEALTH_LAB_CHAT_DRAFT_EVENT, appendWealthLabDraft);
    }, [attach.addPastedText, t]);

    useEffect(() => {
        const appendDraft = (event: Event) => {
            const draft = (event as CustomEvent<ChatDraft>).detail;
            if (!draft || typeof draft.text !== 'string' || !draft.text.trim()) return;
            attach.addPastedText(draft.text, draft.title, draft.calculation);
            textareaRef.current?.focus();
        };
        window.addEventListener(CHAT_DRAFT_EVENT, appendDraft);
        return () => window.removeEventListener(CHAT_DRAFT_EVENT, appendDraft);
    }, [attach.addPastedText]);

    // focusTrigger
    useEffect(() => {
        if (focusTrigger > 0) textareaRef.current?.focus();
    }, [focusTrigger]);

    // resetTrigger
    useEffect(() => {
        if (resetTrigger > 0) {
            void Promise.resolve().then(() => {
                setValue('');
                setCodeInput(null);
                clearSuggestions();
                if (textareaRef.current) textareaRef.current.style.height = 'auto';
            });
        }
    }, [resetTrigger, clearSuggestions]);

    // 이미지 미리보기 ESC/좌우 키
    useEffect(() => {
        if (previewIndex === null) return;
        const handleKey = (e: globalThis.KeyboardEvent) => {
            if (e.key === 'Escape') setPreviewIndex(null);
            if (e.key === 'ArrowLeft') setPreviewIndex(i => i !== null ? (i - 1 + attach.images.length) % attach.images.length : null);
            if (e.key === 'ArrowRight') setPreviewIndex(i => i !== null ? (i + 1) % attach.images.length : null);
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [previewIndex, attach.images.length]);

    // 커맨드 모달 ESC
    useEffect(() => {
        if (!showCommandModal) return;
        const handleKey = (e: globalThis.KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                setShowCommandModal(false);
            }
        };
        window.addEventListener('keydown', handleKey);
        return () => window.removeEventListener('keydown', handleKey);
    }, [showCommandModal]);

    useEffect(() => {
        const handleGoogleWorkspaceShortcut = (event: globalThis.KeyboardEvent) => {
            if (event.repeat || !(event.metaKey || event.ctrlKey) || !event.shiftKey
                || event.altKey || event.key.toLowerCase() !== 'g') return;
            event.preventDefault();
            onToggleGoogleWorkspace?.();
        };
        window.addEventListener('keydown', handleGoogleWorkspaceShortcut);
        return () => window.removeEventListener('keydown', handleGoogleWorkspaceShortcut);
    }, [googleWorkspaceOpen, onToggleGoogleWorkspace]);

    const autoResize = useCallback(() => {
        if (textareaRef.current) {
            textareaRef.current.style.height = 'auto';
            const newH = Math.min(textareaRef.current.scrollHeight, TEXTAREA_MAX_HEIGHT);
            textareaRef.current.style.height = newH + 'px';
            textareaRef.current.style.overflowY = textareaRef.current.scrollHeight > TEXTAREA_MAX_HEIGHT ? 'auto' : 'hidden';
            textareaRef.current.scrollTop = textareaRef.current.scrollHeight;
        }
    }, []);

    useLayoutEffect(() => { autoResize(); }, [value, autoResize]);

    const insertCommand = (cmd: string) => {
        setShowCommandModal(false);
        slash.clearSuggestions();
        removeAutocompleteToken();
        const pluginCommand = findPluginCommand(cmd);
        if (pluginCommand) {
            openPluginModal(pluginCommand.modalId);
            return;
        }
        if (cmd === '/memo') {
            onOpenMemo?.();
            return;
        }
        if (cmd === '/quickmemo') {
            onOpenQuickMemo?.();
            return;
        }
        if (cmd === '/voicepractice') {
            onOpenVoiceChat?.();
            return;
        }
        if (cmd === '/presentation' || cmd === '/pdf') {
            onOpenPdfModal?.();
            return;
        }
        if (['/clear', '/remember'].includes(cmd) || cmd.startsWith('/')) {
            onSend(cmd);
            return;
        }
        setValue(cmd + ' ');
        setTimeout(() => {
            textareaRef.current?.focus();
            autoResize();
        }, 50);
    };

    const handleSend = async () => {
        if (!attach.validateAttachments()) return;
        const trimmed = value.trim();
        const pastedAppend = attach.pastedTexts.length > 0
            ? '\n\n' + attach.pastedTexts.map(p => `«PASTE:${p.label}»\n${p.content.replaceAll('«/PASTE»', '«\\/PASTE»')}«/PASTE»`).join('\n\n')
            : '';
        const codeAppend = codeInput?.code.trim() ? `${trimmed ? '\n\n' : ''}${formatCodeInput(codeInput)}` : '';
        const fullMessage = trimmed + codeAppend + pastedAppend;
        if ((fullMessage.trim() || attach.images.length > 0 || attach.fileAttachments.length > 0 || articles.length > 0) && !disabled) {
            const prevValue = value;
            const prevCodeInput = codeInput;
            const prevImages = [...attach.images];
            const prevFiles = [...attach.fileAttachments];
            const prevPastedTexts = [...attach.pastedTexts];
            setValue('');
            setCodeInput(null);
            attach.clearAll();
            slash.clearSuggestions();
            if (textareaRef.current) textareaRef.current.style.height = 'auto';
            const result = onSend(
                fullMessage, prevImages, prevFiles, selectedMcps.map(server => server.id), selectedKnowledgeCollectionIds,
                isKoreanLanguage ? selectedExternalResourceIds : [], isKoreanLanguage ? selectedExternalDocuments : [],
            );
            if (result instanceof Promise) {
                const sent = await result;
                if (sent === false) {
                    setValue(prevValue);
                    setCodeInput(prevCodeInput);
                    attach.setImages(prevImages);
                    attach.setFileAttachments(prevFiles);
                    attach.setPastedTexts(prevPastedTexts);
                }
            }
        }
    };

    const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' && e.repeat) {
            e.preventDefault();
            e.stopPropagation();
            return;
        }
        if (
            slash.slashSuggestions.length > 0
            && (e.key === 'ArrowDown' || e.key === 'ArrowUp')
        ) {
            shouldScrollSlashSuggestionRef.current = true;
        }
        if (mcpMentionQuery !== null) {
            if (e.key === 'ArrowDown' && visibleMcpServers.length) { e.preventDefault(); setMcpMentionIndex(index => (index + 1) % visibleMcpServers.length); return; }
            if (e.key === 'ArrowUp' && visibleMcpServers.length) { e.preventDefault(); setMcpMentionIndex(index => (index - 1 + visibleMcpServers.length) % visibleMcpServers.length); return; }
            if (e.key === 'Enter' && !e.shiftKey && visibleMcpServers[mcpMentionIndex]) {
                e.preventDefault();
                e.stopPropagation();
                selectMention(visibleMcpServers[mcpMentionIndex]);
                return;
            }
            if (e.key === 'Escape') { e.preventDefault(); setMcpMentionQuery(null); return; }
        }
        const consumed = slash.handleKeyDown(e, insertCommand);
        if (consumed) return;
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            if (!disabled) handleSend();
        }
    };

    const placeholder = isModelLoading
        ? t(isDecisionModelUnloading ? 'chatInput.decisionModelUnloading' : 'chatInput.modelLoading')
        : isImageMode
            ? modelType === 'image_edit'
                ? t('chatInput.imageEditPlaceholder')
                : t('chatInput.imageGenPlaceholder')
            : t('chatInput.placeholder');

    const hasAttachments = attach.images.length > 0 || attach.fileAttachments.length > 0
        || attach.pastedTexts.length > 0 || articles.length > 0 || selectedMcps.length > 0
        || selectedExternalDocuments.length > 0 || Boolean(codeInput);

    const clearAllAttachments = () => {
        attach.clearAll();
        onArticleRemoveAll?.();
        setSelectedMcps([]);
        updateExternalDocumentSelections(() => []);
        setCodeInput(null);
    };

    return (
        <>
            <div
                className={`chat-input-wrap${panels.activePanel ? ' panel-open' : ''}`}
                onDragOver={e => e.preventDefault()}
                style={{position: 'relative'}}
            >
                {mcpMentionQuery !== null && <div ref={promptSuggestionsRef}><McpMentionMenu query={mcpMentionQuery} selectedIds={selectedMcps.map(server => server.id)} activeIndex={mcpMentionIndex} onActiveIndexChange={setMcpMentionIndex} onVisibleServersChange={setVisibleMcpServers} onSelect={selectMention}/></div>}

                {/* / 슬래시 자동완성 */}
                {slash.slashSuggestions.length > 0 && (
                    <div className="slash-command-menu">
                        <div className="slash-command-header">{t('inputMenu.commandList')}</div>
                        <div ref={slashSuggestionsRef} className="slash-command-list">
                        {slash.slashSuggestions.map((c, i) => {
                            return (
                            <button type="button"
                                key={c.cmd}
                                onClick={() => insertCommand(c.cmd)}
                                className={`slash-command-item${i === slash.selectedSuggestion ? ' active' : ''}`}
                                onMouseEnter={() => slash.setSelectedSuggestion(i)}
                            >
                                <div>
                                    <div className="slash-command-name">{c.name || c.cmd}</div>
                                    <div className="slash-command-description">{t(`commands.${c.cmd.slice(1)}_desc`, {defaultValue: c.desc})}</div>
                                </div>
                            </button>
                            );
                        })}
                        </div>
                    </div>
                )}

                {/* 드래그 오버레이 */}
                {externalDragging && modelType !== 'image_gen' && (
                    <div style={{
                        position: 'absolute', inset: 0, zIndex: 10,
                        background: 'rgba(99,102,241,0.12)', border: '2px dashed rgba(99,102,241,0.6)',
                        borderRadius: 'var(--r)', display: 'flex', alignItems: 'center',
                        justifyContent: 'center', pointerEvents: 'none',
                    }}/>
                )}

                <div className={`chat-input-container${isImageMode ? ' image-mode' : ''}`}>
                    {hasAttachments && <button type="button" className="btn-delete-all chat-input-clear-attachments" aria-label={t('uiAuditFinal.removeAll')} onClick={clearAllAttachments}>
                        <span className="chat-input-clear-icon" aria-hidden="true">
                            <Paperclip size={16}/>
                            <X size={9} className="chat-input-clear-icon__cross"/>
                        </span>
                    </button>}
                    {/* 첨부 기사 목록 */}
                    <ArticleList
                        articles={articles}
                        onRemove={url => onArticleRemove?.(url)}
                        onRemoveAll={() => onArticleRemoveAll?.()}
                    />

                    {/* 첨부 미리보기 */}
                    {attach.isConverting && <ImageConversionStatus/>}
                    <AttachmentPreview
                        images={attach.images}
                        fileAttachments={attach.fileAttachments}
                        pastedTexts={attach.pastedTexts}
                        modelType={modelType}
                        onRemoveImage={attach.removeImage}
                        onRemoveFile={attach.removeFileAttachment}
                        onRemovePastedText={attach.removePastedText}
                        onImageClick={setPreviewIndex}
                    />

                    {codeInput && <CodeInputBlock value={codeInput} onChange={setCodeInput} onRemove={() => setCodeInput(null)} onSend={handleSend} disabled={disabled}/>}

                    {/* textarea 행 */}
                    {(selectedMcps.length > 0 || selectedExternalDocuments.length > 0) && <div className="selected-mcp-chips">
                        {isKoreanLanguage && selectedExternalDocuments.map(document => <div className="selected-mcp-chip knowledge-source-chip is-external" key={`${document.source_id}:${document.document_id}`}>
                            <span className="selected-mcp-chip-icon"><FileText size={11}/></span><span>{document.title}</span>
                            <button type="button" className="attachment-remove-btn" aria-label={t('mcpMenu.removeSelected')} onClick={() => updateExternalDocumentSelections(current => current.filter(item => item.source_id !== document.source_id || item.document_id !== document.document_id))}><X size={10}/></button>
                        </div>)}
                        {selectedMcps.map(server => {
                            const customName = typeof server.config?.name === 'string' ? server.config.name : server.type;
                            return <div className="selected-mcp-chip" key={server.id}>
                            <span className="selected-mcp-chip-icon"><Wrench size={12} aria-hidden="true"/></span>
                            <span>{getCustomMcpName(server) ?? t(`settings:mcpCatalog.servers.${server.type}`, {defaultValue: customName})}</span>
                            <button type="button" className="attachment-remove-btn" aria-label={t('mcpMenu.removeSelected')} onClick={() => setSelectedMcps(current => current.filter(item => item.id !== server.id))}><X size={10}/></button>
                        </div>})}
                    </div>}
                    <div className="chat-input-row">
                        <div className="chat-input-field">
                            {isModelLoading && (
                                <div className="chat-model-loading" role="status" aria-live="polite">
                                    <span className="chat-model-loading-spinner" aria-hidden="true"/>
                                    <span className="chat-model-loading-label">
                                        {isDecisionModelUnloading
                                            ? t('chatInput.decisionModelUnloading')
                                            : loadingModel || selectedModel
                                            ? t('chatInput.modelLoadingWithName', {model: loadingModel || selectedModel})
                                            : t('chatInput.modelLoading')}
                                    </span>
                                </div>
                            )}
                            <textarea
                                ref={textareaRef}
                                className={`chat-input${isImageMode ? ' image-mode-input' : ''}`}
                                placeholder={placeholder}
                                value={value}
                                readOnly={isModelLoading}
                                onChange={e => {
                                    if (isModelLoading) return;
                                    const prose = e.target.selectionStart === e.target.value.length && modelType === 'chat' && !codeInput?.code.trim()
                                        ? removeCodeBlockTrigger(e.target.value)
                                        : null;
                                    if (prose !== null) {
                                        setValue(prose);
                                        setCodeInput(current => current ?? {language: '', code: ''});
                                        setMcpMentionQuery(null);
                                        slash.clearSuggestions();
                                        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.code-input-block__editor')?.focus());
                                        return;
                                    }
                                    const cursor = e.target.selectionStart;
                                    const token = e.target.value.slice(0, cursor).match(/[@/][^\s@/]*$/);
                                    autocompleteRange.current = token ? {start: token.index!, end: cursor} : null;
                                    const mention = token?.[0].startsWith('@') ? token[0].slice(1) : null;
                                    setMcpMentionQuery(mention);
                                    if (mention !== null) {
                                        setMcpMentionIndex(0);
                                        slash.clearSuggestions();
                                    } else {
                                        slash.handleValueChange(token?.[0] ?? '');
                                    }
                                    setValue(e.target.value);
                                    autoResize();
                                }}
                                onKeyDown={handleKeyDown}
                                onPaste={e => {
                                    const parsed = parseFencedCodeInput(e.clipboardData.getData('text'));
                                    if (parsed && !codeInput?.code.trim()) {
                                        e.preventDefault();
                                        setCodeInput(parsed);
                                        requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('.code-input-block__editor')?.focus());
                                        return;
                                    }
                                    attach.handlePaste(e);
                                }}
                                rows={1}
                                style={{width: '100%'}}
                            />
                        </div>
                    </div>

                    {/* 하단 버튼 행 */}
                    <div className="chat-btn-row">
                        <div style={{display: 'flex', alignItems: 'center', gap: '4px', minWidth: 0, flex: 1}}>
                            {voiceAssistantActive ? (
                                <VoiceChatTab
                                    key={resetTrigger}
                                    mode="assistant"
                                    variant="inline"
                                    inputValue={value}
                                    deferListening={disabled}
                                    onStop={onStop}
                                    onClose={() => onCloseVoiceAssistant?.()}
                                    onSend={async (message) => {
                                        const typedPrefix = value.trim();
                                        const spokenMessage = message.trim();
                                        const combinedMessage = typedPrefix && spokenMessage
                                            ? `${typedPrefix}\n${spokenMessage}`
                                            : typedPrefix || spokenMessage;
                                        const sent = await onSend(
                                            combinedMessage,
                                            undefined,
                                            undefined,
                                            selectedMcps.map(server => server.id),
                                            selectedKnowledgeCollectionIds,
                                            selectedExternalResourceIds,
                                            selectedExternalDocuments,
                                        );
                                        if (sent !== false && typedPrefix) {
                                            setValue('');
                                            if (textareaRef.current) textareaRef.current.style.height = 'auto';
                                        }
                                    }}
                                />
                            ) : <>
                            <InputMenu
                                selectedModel={selectedModel}
                                isLocalModel={isLocalModel}
                                modelType={modelType}
                                fileInputRef={attach.fileInputRef}
                                onFileSelect={attach.handleFileSelect}
                                onOpenDocumentModal={() => onOpenDocumentModal?.()}
                                onOpenCommandModal={() => setShowCommandModal(true)}
                                onOpenShortcuts={() => onOpenShortcuts?.()}
                                onOpenSupport={() => onOpenSupport?.()}
                                onOpenMemo={() => onOpenMemo?.()}
                                onOpenQuickMemo={() => onOpenQuickMemo?.()}
                                onOpenGoogleWorkspace={() => onOpenGoogleWorkspace?.()}
                            />

                            <McpMenu/>

                            <ApprovalControl/>

                            <CustomSelect
                                className={`chat-system-prompt-select${selectedPromptId ? ' is-selected' : ''}`}
                                options={systemPrompts.map((prompt): SelectOption => ({value: prompt.id, label: prompt.title}))}
                                value={selectedPromptId ?? ''}
                                onChange={promptId => onSystemPromptSelect?.(promptId === selectedPromptId ? null : promptId || null)}
                                placeholder={t('sidebar.promptSelect')}
                                searchable
                                searchPlaceholder={t('sidebar.promptSearch')}
                                clearable
                                onClear={() => onSystemPromptSelect?.(null)}
                                clearLabel={t('systemPromptModal.clearSelection')}
                                searchAction={
                                    <button type="button" className="custom-select-search-action"
                                            aria-label={t('systemPromptModal.title')}
                                            onClick={() => {
                                                onOpenSystemPromptSettings?.();
                                            }}>
                                        <Settings size={15}/>
                                    </button>
                                }
                                renderTrigger={(selectedLabel, open) => (
                                    <>
                                        <span className="custom-select-trigger-label">
                                            {activePromptTitle || selectedLabel || t('sidebar.promptSelect')}
                                        </span>
                                        <span className={`custom-select-arrow${open ? ' open' : ''}`}>▼</span>
                                    </>
                                )}
                            />

                            <CustomSelect
                                className={`chat-system-prompt-select knowledge-source-select${selectedKnowledgeCollectionIds.length || selectedExternalResourceIds.length ? ' is-selected' : ''}`}
                                dropdownClassName="knowledge-source-dropdown"
                                options={knowledgeSourceTab === 'collections'
                                    ? knowledgeCollections.map(collection => ({value: collection.id, label: collection.name}))
                                    : enabledExternalSources.map(source => {
                                        const name = t(`externalData.sources.${source.nameKey}.name`, {ns: 'settings'});
                                        const documentCount = externalDocumentCounts[source.id];
                                        return {
                                            value: source.id,
                                            disabled: Boolean(source.hasCollector && documentCount !== undefined && documentCount <= 0),
                                            label: source.hasCollector && documentCount !== undefined
                                                ? `${name} (${t('knowledgeSources.documentCount', {count: new Intl.NumberFormat(i18n.resolvedLanguage || i18n.language).format(documentCount)})})`
                                                : name,
                                        };
                                    })}
                                value={knowledgeSourceTab === 'collections'
                                    ? selectedKnowledgeCollectionIds[0] || ''
                                    : selectedExternalResourceIds[0] || ''}
                                selectedValues={knowledgeSourceTab === 'collections' ? selectedKnowledgeCollectionIds : selectedExternalResourceIds}
                                closeOnSelect={false}
                                onChange={value => {
                                    if (knowledgeSourceTab === 'collections') {
                                        setSelectedKnowledgeCollectionIds(current => current.includes(value)
                                            ? current.filter(id => id !== value)
                                            : [...current, value]);
                                        return;
                                    }
                                    if ((externalDocumentCounts[value] || 0) <= 0) return;
                                    setSelectedExternalResourceIds(current => current.includes(value)
                                        ? current.filter(id => id !== value)
                                        : [...current, value]);
                                }}
                                placeholder={t('knowledgeSources.select')}
                                searchable
                                searchPlaceholder={t(knowledgeSourceTab === 'collections' ? 'knowledgeCollections.search' : 'knowledgeSources.searchExternal')}
                                clearable
                                onClear={() => {
                                    setSelectedKnowledgeCollectionIds([]);
                                    setSelectedExternalResourceIds([]);
                                }}
                                onOpen={isKoreanLanguage ? refreshExternalResources : undefined}
                                searchAction={knowledgeSourceTab === 'collections' ? <button type="button" className="custom-select-search-action"
                                    aria-label={t('knowledgeCollections.title')}
                                    onClick={() => setShowKnowledgeCollectionsModal(true)}><Settings size={15}/></button> : <>
                                    <button type="button" className="custom-select-search-action"
                                        aria-label={t('externalData.browser.open', {ns: 'settings'})}
                                        onClick={event => {
                                            event.stopPropagation();
                                            setBrowseAllExternalSources(true);
                                            setShowGov24DataModal(true);
                                        }}><Database size={15}/></button>
                                    <button type="button" className="custom-select-search-action"
                                        aria-label={t('knowledgeSources.externalSettings')}
                                        onClick={() => window.dispatchEvent(new CustomEvent('vyact:open-settings', {detail: {tab: 'externalData'}}))}><Settings size={15}/></button>
                                </>}
                                header={isKoreanLanguage ? <div className="knowledge-source-tabs">
                                    <button type="button" className={knowledgeSourceTab === 'collections' ? 'active' : ''}
                                        onClick={event => { event.stopPropagation(); setKnowledgeSourceTab('collections'); }}>
                                        {t('knowledgeSources.collections')}
                                    </button>
                                    <button type="button" className={knowledgeSourceTab === 'external' ? 'active' : ''}
                                        onClick={event => { event.stopPropagation(); setKnowledgeSourceTab('external'); refreshExternalResources(); }}>
                                        {t('knowledgeSources.external')}
                                    </button>
                                </div> : undefined}
                                afterSearch={<div className="knowledge-source-bulk-actions">
                                    <button type="button" onClick={event => {
                                        event.stopPropagation();
                                        if (knowledgeSourceTab === 'collections') {
                                            setSelectedKnowledgeCollectionIds(knowledgeCollections.map(collection => collection.id));
                                        } else {
                                            setSelectedExternalResourceIds(enabledExternalSources
                                                .filter(source => (externalDocumentCounts[source.id] || 0) > 0)
                                                .map(source => source.id));
                                        }
                                    }}>{t('selectAll', {ns: 'common'})}</button>
                                    <button type="button" disabled={knowledgeSourceTab === 'collections' ? !selectedKnowledgeCollectionIds.length : !selectedExternalResourceIds.length} onClick={event => {
                                        event.stopPropagation();
                                        if (knowledgeSourceTab === 'collections') setSelectedKnowledgeCollectionIds([]);
                                        else setSelectedExternalResourceIds([]);
                                    }}>{t('deselectAll', {ns: 'common'})}</button>
                                </div>}
                                emptyState={<div className="custom-select-empty">{t(knowledgeSourceTab === 'collections' ? 'knowledgeCollections.empty' : 'knowledgeSources.noExternalData')}</div>}
                                renderOption={knowledgeSourceTab === 'external' ? (option, isSelected) => <>
                                    <span className="custom-select-item-label">{option.label}</span>
                                    {isSelected && <span className="custom-select-check" aria-hidden="true">
                                        <Check size={16} strokeWidth={2.5}/>
                                    </span>}
                                    {(() => {
                                        const source = EXTERNAL_DATA_SOURCES.find(item => item.id === option.value);
                                        const canBrowse = Boolean(source?.hasCollector && externalDocumentCounts[option.value] > 0);
                                        return canBrowse && source ? <button type="button" className="knowledge-source-view-button" aria-label={t('knowledgeSources.externalSettings')} onClick={event => {
                                            event.stopPropagation();
                                            setBrowseAllExternalSources(false);
                                            setBrowseExternalSource(source);
                                            setShowGov24DataModal(true);
                                        }}><Database size={15}/></button> : null;
                                    })()}
                                </> : undefined}
                                renderTrigger={(_, open) => {
                                    const selectedCollections = knowledgeCollections.filter(item => selectedKnowledgeCollectionIds.includes(item.id));
                                    const sourceCount = selectedCollections.length + selectedExternalResourceIds.length;
                                    const label = sourceCount > 1
                                        ? t('knowledgeSources.selectedCount', {count: sourceCount})
                                        : selectedCollections[0]?.name || (selectedExternalResourceIds.length
                                            ? t(`externalData.sources.${EXTERNAL_DATA_SOURCES.find(source => source.id === selectedExternalResourceIds[0])?.nameKey || 'gov24'}.name`, {ns: 'settings'})
                                            : t('knowledgeSources.select'));
                                    return <><span className="custom-select-trigger-label">{label}</span><span className={`custom-select-arrow${open ? ' open' : ''}`}>▼</span></>;
                                }}
                            />
                            </>}
                        </div>

                        {!voiceAssistantActive && (
                        <div style={{display: 'flex', gap: '6px', alignItems: 'center', flexShrink: 0, marginLeft: '8px'}}>
                            {!isImageMode && (
                                <button type="button" className="voice-chat-btn" onClick={onOpenVoiceAssistant}
                                        aria-label={t('chatInput.voiceAssistant')}>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                         strokeWidth="2">
                                        <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/>
                                        <path d="M19 10v2a7 7 0 0 1-14 0v-2"/>
                                        <line x1="12" y1="19" x2="12" y2="23"/>
                                        <line x1="8" y1="23" x2="16" y2="23"/>
                                    </svg>
                                </button>
                            )}
                            <button
                                className={`send-btn${isImageMode ? ' image-mode-send' : ''}${disabled && onStop ? ' stop-mode' : ''}`}
                                onClick={disabled && onStop ? onStop : handleSend}
                                disabled={(!disabled && attach.isConverting) || !disabled && !onStop && (!value.trim() && !codeInput?.code.trim() && attach.images.length === 0 && attach.fileAttachments.length === 0 && attach.pastedTexts.length === 0)}
                                aria-label={disabled && onStop ? t('chatInput.stop') : disabled ? t('chatInput.waiting') : isImageMode ? t('chatInput.imageGen') : t('chatInput.send')}
                            >
                                {disabled && onStop ? (
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                                        <rect x="6" y="6" width="12" height="12" rx="2"/>
                                    </svg>
                                ) : isImageMode ? (
                                    <WandSparkles size={20} strokeWidth={2}/>
                                ) : (
                                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                                         strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                        <line x1="12" y1="18" x2="12" y2="5"/>
                                        <polyline points="6 11 12 5 18 11"/>
                                    </svg>
                                )}
                            </button>
                        </div>
                        )}
                    </div>

                    {/* 미니 플레이어 — chat-btn-row 아래 */}
                    {panels.minimizedPanels.map(panelId => {
                        const definition = sidePanels.find(item => item.id === panelId);
                        return <React.Fragment key={panelId}>
                            {definition?.renderMini?.({panels})}
                        </React.Fragment>;
                    })}
                </div>
            </div>

            {/* 커맨드 모달 */}
            {showCommandModal && (
                <CommandModal onClose={() => setShowCommandModal(false)} onSelect={insertCommand}/>
            )}

            <KnowledgeCollectionsModal
                isOpen={showKnowledgeCollectionsModal}
                collections={knowledgeCollections}
                onClose={() => setShowKnowledgeCollectionsModal(false)}
                onCreate={async data => { const created = await api.createKnowledgeCollection(data); updateCachedKnowledgeCollections(items => [created, ...items]); }}
                onUpdate={async (id, data) => { const updated = await api.updateKnowledgeCollection(id, data); updateCachedKnowledgeCollections(items => items.map(item => item.id === id ? updated : item)); }}
                onDelete={async id => { await api.deleteKnowledgeCollection(id); updateCachedKnowledgeCollections(items => items.filter(item => item.id !== id)); setSelectedKnowledgeCollectionIds(current => current.filter(collectionId => collectionId !== id)); }}
                onReorder={async collectionIds => { await api.reorderKnowledgeCollections(collectionIds); updateCachedKnowledgeCollections(items => collectionIds.map(id => items.find(item => item.id === id)).filter((item): item is KnowledgeCollection => Boolean(item))); }}
            />
            <Gov24DataModal
                key={showGov24DataModal ? (browseAllExternalSources ? 'all' : browseExternalSource.id) : 'closed'}
                isOpen={showGov24DataModal}
                onClose={() => setShowGov24DataModal(false)}
                sourceId={browseExternalSource.id}
                sourceNameKey={browseExternalSource.nameKey}
                sources={browseAllExternalSources ? enabledExternalSources
                    .map(source => ({id: source.id, nameKey: source.nameKey})) : undefined}
                selectedDocuments={selectedExternalDocuments}
                onToggleDocument={toggleExternalDocumentSelection}
            />

            {/* 이미지 미리보기 */}
            {previewIndex !== null && attach.images[previewIndex] && (
                <ImageViewer
                    images={attach.images.map(img => ({src: URL.createObjectURL(img), alt: img.name}))}
                    currentIndex={previewIndex}
                    onClose={() => setPreviewIndex(null)}
                    onIndexChange={setPreviewIndex}
                />
            )}
        </>
    );
};

export default ChatInput;
