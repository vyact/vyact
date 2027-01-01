import ImageConversionStatus from '../common/ImageConversionStatus';
import type {DetailStockAction} from './detailStockAction';
import HelpIcon from '../common/HelpIcon';
import type {TradePrice} from '../../services/manualTrade';
import type {selectedTrendContext} from '../../services/investorTrends';
import vyactLogo from '../../assets/vyact-icon.png';
import {GLOBAL_INDICATOR_SYMBOLS, GLOBAL_INDICATOR_KEYS, supportsStockFinancials} from '../../utils/stockSymbols';
import {getReasoningRequestValue} from '../../utils/reasoning';
import StockContextPeriod from './StockContextPeriod';
import {normalizeContextRange, type StockContextRange} from './stockContextRange';
import './StockSymbolLabel.css';
import type {StockGroup} from './useStockGroups';
import {chartSnapshotPng, type ChartSnapshotContext, type ChartSnapshot} from './chartSnapshot';
import {useCallback, useEffect, useRef, useState, type RefObject, type ReactNode} from 'react';
import {ChartColumnIncreasing, Plus, Paperclip, ArrowUp, Square, X, History, Bookmark, MessageSquareText} from 'lucide-react';
import {useTranslation} from 'react-i18next';
import StockSavedQuestionsDialog from './StockSavedQuestionsDialog';
import StockChatPreparation, {type StockPreparationProgress} from './StockChatPreparation';
import useStockHistoryShortcut from './useStockHistoryShortcut';
import StockPromptQuick from './StockPromptQuick';
import type {StockPrompts} from './useStockPrompts';
import StockPromptSettings from './StockPromptSettings';
import StockChatHistory from './StockChatHistory';
import ImageAttachmentPreview from '../common/ImageAttachmentPreview/ImageAttachmentPreview';
import AttachmentPreview from '../ChatInput/AttachmentPreview';
import ConfirmModal from '../common/ConfirmModal/ConfirmModal';
import {DOCUMENT_FILE_ACCEPT} from '../../utils/fileValidation';
import AttachmentImageViewer from '../common/AttachmentImageViewer';
import {useAttachments} from '../ChatInput/useAttachments';
import Message from '../Message/Message';
import type {Message as ChatMessage, ToolActivity, MessageAttachment} from '../../types';
import {readStockChatStream, StockChatStreamError} from '../../services/stockChatStream';
import {getAnalysisStatus, getToolActivityLabel, getToolActivityDetail, isToolActivityResultFailed} from '../../utils/toolActivity';
import type {DailyPrice, StockMarket, StockSymbol} from '../../services/stockAnalysis';
import {assertOk} from '../../utils/apiError';
import {Tooltip} from '../common/Tooltip/Tooltip';
import StockReferenceScopeSelect, {type StockReferenceScope} from './StockReferenceScopeSelect';
import ToggleSwitch from '../common/ToggleSwitch/ToggleSwitch';
import {MARKET_INDEX_LABELS} from './marketIndexLabels';
import useStockDirectory from './useStockDirectory';
import CustomSelect from '../CustomSelect/CustomSelect';
import McpPromptInput from '../common/McpPromptInput';
import useSelectedMcpTools from '../common/useSelectedMcpTools';
import useImagePaste from '../common/useImagePaste';
import useAutoSizeTextarea from '../common/useAutoSizeTextarea';
import './StockDiscussionSidebar.css';

const EMPTY_DROP_FILES: File[] = [];
const MAX_REFERENCE_STOCKS = 5;
const HISTORY_LIMIT = 20;
const DEFAULT_CONTEXT_DAYS = 60;
const MAX_CONTEXT_DAYS = 500;
const PREFERENCES_KEY = 'vyact:stock-discussion:preferences';
function readPreferences(): {basicMode: boolean; includePrices: boolean; includeJournal: boolean; days: number; toolIds: string[] | undefined; includeFinancials: boolean; periodMode: 'recent' | 'range'; lastRange: StockContextRange} {
    try {
        const value = JSON.parse(localStorage.getItem(PREFERENCES_KEY) ?? '{}');
        return {basicMode: value.basicMode === true, includePrices: value.includePrices === true, includeJournal: value.includeJournal === true, periodMode: value.periodMode === 'range' ? 'range' : 'recent', lastRange: normalizeContextRange(value.lastRange), includeFinancials: value.includeFinancials === true, days: Number.isInteger(value.days) && value.days >= 1 && value.days <= MAX_CONTEXT_DAYS ? value.days : DEFAULT_CONTEXT_DAYS,
            toolIds: Array.isArray(value.toolIds) ? value.toolIds.filter((id: unknown): id is string => typeof id === 'string') : undefined};
    } catch {return {basicMode: false, includePrices: false, includeJournal: false, days: DEFAULT_CONTEXT_DAYS, toolIds: undefined, includeFinancials: false, periodMode: 'recent', lastRange: null};}
}

export default function StockDiscussionSidebar({prompts, stock, tradePrices, onRequestDates, priceRows = [], groups, emptyMessage, scopeType = 'group', groupPicker, groupSampling, detailAction, trendContext, market, directory, captureChart, onReveal, isVisible = true}: {prompts: StockPrompts; tradePrices?: TradePrice[] | ((signal: AbortSignal) => Promise<TradePrice[]>); isVisible?: boolean; captureChart?: RefObject<(() => ChartSnapshot) | null>; stock: StockSymbol; onRequestDates?: () => void; priceRows?: Pick<DailyPrice, 'day'>[]; scopeType?: 'group' | 'sector' | 'selection'; groups?: StockGroup[]; emptyMessage?: string; groupPicker?: ReactNode; groupSampling?: ReactNode; detailAction?: DetailStockAction; trendContext?: ReturnType<typeof selectedTrendContext>; onReveal?: () => void; market: StockMarket; directory: StockSymbol[]}) {
    const {t, i18n} = useTranslation('main');
    const tr = (key: string) => t(`stockAnalysis.discussion.${key}`);
    const [preferences, setPreferences] = useState(readPreferences);
    const {basicMode: basicOnly} = preferences;
    const isJournal = typeof tradePrices === 'function';
    const pricePreference = isJournal ? 'includeJournal' : 'includePrices';
    const includePrices = preferences[pricePreference];
    const priceLabel = tr(isJournal ? 'journalPositions' : 'tradePrices');
    const basicHint = tr('basicOnly');
    const supportsFinancials = supportsStockFinancials(stock.symbol);
    const contextRange = preferences.periodMode === 'range' ? preferences.lastRange : null;
    const setContextRange = useCallback((range: StockContextRange) => setPreferences(current => ({
        ...current, periodMode: range ? 'range' : 'recent', lastRange: range ?? current.lastRange,
    })), []);
    const {selectedServers, setSelectedServers} = useSelectedMcpTools(preferences.toolIds, toolIds => setPreferences(current => ({...current, toolIds})), 'keenable');
    const [referenceStocks, setReferenceStocks] = useState<StockSymbol[]>([]);
    const [messages, setMessages] = useState<ChatMessage[]>([]);
    const [conversationId, setConversationId] = useState<string>(() => crypto.randomUUID());
    const [draggingFiles, setDraggingFiles] = useState(false);
    const fileDragDepth = useRef(0);
    const [historyOpen, setHistoryOpen] = useState(false);
    const [savedQuestionsOpen, setSavedQuestionsOpen] = useState(false);
    const [savedQuestionDraft, setSavedQuestionDraft] = useState<string | null>(null);
    const [chartAttachment, setChartAttachment] = useState<(MessageAttachment & {chart_context: ChartSnapshotContext}) | null>(null);
    const draftAttachments = useAttachments('chat', EMPTY_DROP_FILES, undefined, undefined, true, false);
    const [zipConfirmation, setZipConfirmation] = useState<{original_name: string; total_eligible: number; default_limit: number} | null>(null);
    const zipResolver = useRef<((limit: number | null) => void) | null>(null);
    const resolveZip = (limit: number | null) => {zipResolver.current?.(limit); zipResolver.current = null; setZipConfirmation(null);};
    useEffect(() => () => zipResolver.current?.(null), []);
    const [previewIndex, setPreviewIndex] = useState<number | null>(null);
    const [attachingChart, setAttachingChart] = useState(false);
    const [chartError, setChartError] = useState(false);
    const attachChart = async () => {
        if (!captureChart?.current || attachingChart || busy) return;
        setAttachingChart(true);
        setChartError(false);
        try {
            const snapshot = captureChart.current();
            const blob = await chartSnapshotPng(snapshot.canvas);
            const data = new FormData();
            data.append('file', blob, `${snapshot.context.symbol}-chart.png`);
            const response = await fetch('/api/images/upload', {method: 'POST', body: data});
            await assertOk(response);
            const uploaded = await response.json();
            setPreviewIndex(null);
            setChartAttachment({chart_context: snapshot.context, type: 'image', filename: uploaded.filename, original_name: uploaded.original_name});
        } catch {setChartError(true);} finally {setAttachingChart(false);}
    };
    const emptyGroupScope = groups !== undefined && !groups.some(group => group.symbols.length > 0);
    const questionPlaceholder = emptyGroupScope
        ? emptyMessage ?? (scopeType === 'group' ? t('stockAnalysis.groups.emptyHint') : tr(`${scopeType}EmptyPlaceholder`))
        : tr(groups && scopeType !== 'selection' ? `${scopeType}Placeholder` : 'placeholder');
    const [question, setQuestion] = useState('');
    const [busy, setBusy] = useState(false);
    useImagePaste(isVisible && !busy, draftAttachments.handlePaste);
    useStockHistoryShortcut(() => {if (!historyOpen) onReveal?.(); setHistoryOpen(open => !open);}, busy, historyOpen);
    const [preparation, setPreparation] = useState<StockPreparationProgress | null>(null);
    const [error, setError] = useState(false);
    const [referenceMarket, setReferenceMarket] = useState<StockReferenceScope>(market);
    const language = i18n.resolvedLanguage ?? i18n.language;
    const {rows: referenceDirectory, error: directoryError, reload} = useStockDirectory(referenceMarket === 'global' ? market : referenceMarket, language, !groups && referenceMarket !== 'global', market, directory);
    const referenceCandidates = referenceMarket === 'global'
        ? GLOBAL_INDICATOR_SYMBOLS.map(symbol => ({symbol, name: t(`stockAnalysis.globalIndicators.${GLOBAL_INDICATOR_KEYS[symbol]}`)}))
        : [...MARKET_INDEX_LABELS[referenceMarket].map(item => ({symbol: item.symbol, name: t(`stockAnalysis.${item.key}`)})), ...(referenceDirectory ?? [])];
    const textarea = useRef<HTMLTextAreaElement>(null);
    useAutoSizeTextarea(textarea, question, 180);
    const controller = useRef<AbortController | null>(null);
    const messageList = useRef<HTMLDivElement>(null);
    const followLatest = useRef(true);
    const previousScrollTop = useRef(0);
    const id = `stock-discussion-${market}-${stock.symbol}`;

    useEffect(() => () => controller.current?.abort(), []);
    const previousScope = useRef(id);
    useEffect(() => {
        if (previousScope.current === id) return;
        previousScope.current = id;
        controller.current?.abort();
        controller.current = null;
        setBusy(false); setPreparation(null); setError(false);
        setConversationId(crypto.randomUUID()); setMessages([]); setQuestion('');
        draftAttachments.clearAll(); setPreviewIndex(null); setChartAttachment(null); setChartError(false); setHistoryOpen(false); setSavedQuestionsOpen(false);
        followLatest.current = true;
    }, [id]);
    useEffect(() => {
        try {localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));} catch { /* Optional preferences. */ }
    }, [preferences]);
    useEffect(() => {
        const frame = requestAnimationFrame(() => {
            const list = messageList.current;
            if (list && followLatest.current) {list.scrollTop = list.scrollHeight; previousScrollTop.current = list.scrollTop;}
        });
        return () => cancelAnimationFrame(frame);
    }, [messages, busy, preparation]);

    const send = async () => {
        const text = question.trim();
        if (prompts.pending || !text || emptyGroupScope || busy || attachingChart || controller.current) return;
        if (!draftAttachments.validateAttachments()) return;
        const names = new Map(directory.map(item => [item.symbol, item.name]));
        const identify = (symbol: string) => ({symbol, name: names.get(symbol) ?? symbol});
        const request = new AbortController();
        controller.current = request;
        setBusy(true);
        setPreparation(basicOnly ? null : {completed: 0, total: new Set(groups ? groups.flatMap(group => group.symbols) : [stock.symbol, ...referenceStocks.map(item => item.symbol)]).size, failed: 0});
        setError(false);
        followLatest.current = true;
        const userId = crypto.randomUUID();
        const assistantId = crypto.randomUUID();
        const startedAt = Date.now();
        const attachments: MessageAttachment[] = chartAttachment ? [chartAttachment] : [];
        let prices: TradePrice[] | undefined;
        try {
            if (includePrices) prices = typeof tradePrices === 'function' ? await tradePrices(request.signal) : tradePrices;
            for (const image of draftAttachments.images) {
                const data = new FormData();
                const extension = image.name.split('.').pop()?.toLowerCase();
                const safeExtension = extension && /^[a-z0-9]+$/.test(extension) ? extension : 'png';
                data.append('file', image, `${crypto.randomUUID()}.${safeExtension}`);
                const response = await fetch('/api/images/upload', {method: 'POST', body: data, signal: request.signal});
                await assertOk(response);
                const uploaded = await response.json();
                attachments.push({type: 'image', filename: uploaded.filename, original_name: image.name});
            }
            for (const {file} of draftAttachments.fileAttachments) {
                const data = new FormData();
                data.append('file', file);
                const response = await fetch('/api/files/upload', {method: 'POST', body: data, signal: request.signal});
                await assertOk(response);
                let uploaded = await response.json();
                if (uploaded.type === 'zip_confirm_needed') {
                    const limit = await new Promise<number | null>(resolve => {
                        zipResolver.current = resolve;
                        setZipConfirmation(uploaded);
                        request.signal.addEventListener('abort', () => resolveZip(null), {once: true});
                    });
                    if (limit === null || request.signal.aborted) throw new Error('upload_cancelled');
                    const params = new URLSearchParams({saved_name: uploaded.saved_name, original_name: uploaded.original_name, max_files: String(limit)});
                    const confirmed = await fetch(`/api/files/upload/zip-confirm?${params}`, {method: 'POST', signal: request.signal});
                    await assertOk(confirmed);
                    uploaded = await confirmed.json();
                }
                attachments.push(uploaded);
            }
        } catch {
            if (!request.signal.aborted) {setError(true); setBusy(false); setPreparation(null);}
            if (controller.current === request) controller.current = null;
            return;
        }
        if (request.signal.aborted) return;
        draftAttachments.clearAll();
        setPreviewIndex(null);
        setChartAttachment(null);
        setMessages(previous => [...previous, {id: userId, role: 'user', content: text, attachments, timestamp: new Date(startedAt).toISOString()},
            {id: assistantId, role: 'assistant', content: ''}].slice(-HISTORY_LIMIT) as ChatMessage[]);
        setQuestion('');
        const updateAssistant = (update: (message: ChatMessage) => ChatMessage) => {
            if (request.signal.aborted) return;
            setMessages(previous => previous.map(message => message.id === assistantId ? update(message) : message));
        };
        try {
            const response = await fetch('/api/stock-analysis/chat', {
                method: 'POST', signal: request.signal, headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({stream: true, conversation_id: conversationId, symbol: stock.symbol, name: basicOnly && groups ? '' : stock.name, question: text,
                    selected_mcp_ids: selectedServers.map(server => server.id),
                    trade_prices: prices?.length ? prices : undefined,
                    attachments, include_financials: supportsFinancials && preferences.includeFinancials,
                    ...(basicOnly ? {
                        basic_only: true,
                        basic_stocks: groups && [...new Set(groups.flatMap(group => group.symbols))].map(identify),
                    } : {market,
                    prompt_menu: prompts.menu,
                    trend_context: trendContext,
                    groups: groups?.map(group => ({name: group.name, total_stocks: group.totalStocks, selection_limit: group.selectionLimit, stocks: group.symbols.map(identify)})),
                    reference_stocks: referenceStocks.map(item => ({symbol: item.symbol, name: item.name})),
                    reasoning: getReasoningRequestValue(), context_days: contextRange ? MAX_CONTEXT_DAYS : preferences.days, context_start: contextRange?.start, context_end: contextRange?.end,
                    language: i18n.resolvedLanguage ?? i18n.language, messages: messages.filter(message => !message.isError).slice(-HISTORY_LIMIT).map(({role, content, attachments}) => ({role, content, attachments})).filter(message => message.content.trim())})}),
            });
            await assertOk(response);
            await readStockChatStream(response, event => {
                if (request.signal.aborted) return;
                if (event.type === 'preparation' && event.completed !== undefined && event.total !== undefined && event.failed !== undefined) {
                    setPreparation({completed: event.completed, total: event.total, failed: event.failed});
                }
                if (['model', 'token', 'tool', 'reset'].includes(event.type)) setPreparation(null);
                if (event.type === 'sources') updateAssistant(message => ({...message, articleSources: event.sources}));
                if (event.type === 'model') updateAssistant(message => ({...message, model: event.model}));
                if (event.type === 'stats' && !request.signal.aborted) {
                    const {type: _type, ...stats} = event;
                    setMessages(previous => previous.map(message => message.id === userId || message.id === assistantId ? {...message, stats} : message));
                }
                if (event.type === 'reset') updateAssistant(message => ({...message, content: ''}));
                if (event.type === 'token' && event.text) updateAssistant(message => ({...message, content: message.content + event.text}));
                if (event.type === 'tool') {
                    if (event.phase === 'judging') {
                        updateAssistant(message => ({...message, toolStatus: getAnalysisStatus(event, t)}));
                        return;
                    }
                    const completed = event.phase === 'end';
                    updateAssistant(message => {
                        const log = [...(message.activityLog ?? [])];
                        let existing = -1;
                        if (completed) {
                            for (let index = log.length - 1; index >= 0; index--) {
                                if (log[index].name === event.name && log[index].phase === 'running') {existing = index; break;}
                            }
                        }
                        const activity: ToolActivity = {
                            id: existing >= 0 ? log[existing].id : crypto.randomUUID(), name: event.name,
                            phase: completed ? 'completed' : 'running', group: 'tool',
                            label: getToolActivityLabel(event.name, t),
                            detail: getToolActivityDetail(event.args), startedAt: existing >= 0 ? log[existing].startedAt : Date.now(),
                            ...(completed ? {completedAt: Date.now(), outcome: isToolActivityResultFailed(event.result) ? 'failed' as const : 'success' as const} : {}),
                        };
                        if (existing >= 0) log[existing] = activity;
                        else log.push(activity);
                        return {...message, activityLog: log, toolStatus: activity};
                    });
                }
            });
            updateAssistant(message => ({...message, timestamp: new Date().toISOString()}));
        } catch (error) {
            updateAssistant(message => ({
                ...message,
                content: error instanceof StockChatStreamError ? error.message : tr('error'),
                isError: true,
                timestamp: new Date().toISOString(),
            }));
        } finally {
            if (controller.current === request) controller.current = null;
            if (!request.signal.aborted) {setBusy(false); setPreparation(null);}
        }
    };

    const startNewConversation = () => {
        draftAttachments.clearAll(); setPreviewIndex(null); setChartAttachment(null); setChartError(false); setConversationId(crypto.randomUUID()); setMessages([]); setQuestion(''); setError(false); setHistoryOpen(false);
    };

    return <aside className={`stock-discussion${draggingFiles ? ' is-dragging-files' : ''}`} aria-label={tr('title')}
        onDragEnter={event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault(); event.stopPropagation();
            fileDragDepth.current += 1;
            if (!busy) setDraggingFiles(true);
        }}
        onDragOver={event => {
            if (!event.dataTransfer.types.includes('Files')) return;
            event.preventDefault(); event.stopPropagation();
            event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
        }}
        onDragLeave={event => {
            if (!event.dataTransfer.types.includes('Files') && fileDragDepth.current === 0) return;
            event.preventDefault(); event.stopPropagation();
            fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
            if (fileDragDepth.current === 0) setDraggingFiles(false);
        }}
        onDrop={event => {
            if (!event.dataTransfer.types.includes('Files') && !event.dataTransfer.files.length) return;
            event.preventDefault(); event.stopPropagation();
            fileDragDepth.current = 0; setDraggingFiles(false);
            if (!busy) draftAttachments.addFiles(Array.from(event.dataTransfer.files));
        }}>
        {draggingFiles && <div className="stock-discussion-file-drop-hint" role="status">{t('pdfModal.dropFiles')}</div>}
        <header className="stock-discussion-header">
            {groups ? groupPicker : <div className="stock-discussion-instrument"><strong>{stock.name}</strong><span className="stock-symbol-label">{stock.symbol}</span></div>}
            <div className="stock-discussion-header-actions">
                <button type="button" className="stock-discussion-header-action" aria-label={tr('historyTitle')} data-tooltip-disabled="" disabled={busy}
                    onClick={() => setHistoryOpen(true)}><History size={18} aria-hidden="true"/></button>
                <button type="button" className="stock-discussion-header-action" disabled={busy} aria-label={tr('newConversation')} onClick={startNewConversation}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h7"/><path d="M19 2v6M16 5h6"/></svg></button>
            </div>
            {groupSampling}
            {detailAction && <div className="stock-discussion-detail-actions">
                <button type="button" disabled={busy} onClick={detailAction.select}>
                    {t('stockAnalysis.discussion.selectOnly', {name: detailAction.name})}
                </button>
                {detailAction.add && <button type="button" disabled={busy} onClick={detailAction.add}>
                    <Plus size={14} aria-hidden="true"/>{tr('addDetail')}
                </button>}
            </div>}
        </header>
        {!groups && !basicOnly && <section className="stock-discussion-references" aria-label={tr('references')}>
            <div className="stock-discussion-reference-picker">
            <Tooltip content={tr('referenceHint')} multiline><HelpIcon aria-label={tr('referenceHint')}/></Tooltip>
            <CustomSelect optionsPageSize={100} value="" searchable portal disabled={busy || referenceStocks.length >= MAX_REFERENCE_STOCKS}
                ariaLabel={tr('addReference')} placeholder={tr('addReference')}
                header={<div className="stock-reference-market"><StockReferenceScopeSelect value={referenceMarket} onChange={setReferenceMarket}/></div>}
                options={referenceCandidates.filter(item => item.symbol !== stock.symbol && !referenceStocks.some(reference => reference.symbol === item.symbol))
                    .map(item => ({value: item.symbol, label: `${item.name} · ${item.symbol}`}))}
                onChange={symbol => {
                    const selected = referenceCandidates.find(item => item.symbol === symbol);
                    if (selected) setReferenceStocks(current => current.length < MAX_REFERENCE_STOCKS && !current.some(item => item.symbol === symbol) ? [...current, selected] : current);
                }}/>
            </div>
            {referenceMarket !== 'global' && directoryError && <button type="button" className="modal-action-cancel" onClick={reload}>{t('stockAnalysis.retry')}</button>}
            {referenceStocks.length > 0 && <ul>{referenceStocks.map(item => <li key={item.symbol}>
                <span>{item.name} <small>{item.symbol}</small></span>
                <button type="button" disabled={busy} aria-label={t('stockAnalysis.discussion.removeReference', {name: item.name})}
                    onClick={() => setReferenceStocks(current => current.filter(reference => reference.symbol !== item.symbol))}><X size={13}/></button>
            </li>)}</ul>}
        </section>}
        <div className="stock-discussion-panel">
                <div className="stock-discussion-messages" ref={messageList} tabIndex={0}
                    onWheel={event => {if (event.deltaY < 0) followLatest.current = false;}}
                    onKeyDown={event => {if (['PageUp', 'ArrowUp', 'Home'].includes(event.key)) followLatest.current = false;}}
                    onScroll={event => {
                        const list = event.currentTarget;
                        if (list.scrollTop < previousScrollTop.current) followLatest.current = false;
                        if (list.scrollHeight - list.scrollTop - list.clientHeight <= 8) followLatest.current = true;
                        previousScrollTop.current = list.scrollTop;
                    }} role="log" aria-label={tr('ai')} aria-busy={busy}>
                    {!messages.length && !busy && <div className="stock-discussion-empty">
                        <img className="stock-discussion-empty-logo" src={vyactLogo} alt=""/>
                        <h2>{tr('welcome')}</h2>
                        <p>{emptyGroupScope ? emptyMessage ?? t(scopeType === 'group' ? 'stockAnalysis.groups.emptyHint' : 'stockAnalysis.groups.selectStocks') : basicOnly ? basicHint : tr(groups && scopeType !== 'selection' ? `${scopeType}Hint` : 'hint')}</p>
                        <button type="button" className="stock-discussion-empty-shortcuts" onClick={() => {
                            window.dispatchEvent(new KeyboardEvent('keydown', {key: '/', code: 'Slash', ctrlKey: true, cancelable: true}));
                        }}>
                            {t('shortcutModal.showShortcuts')} <kbd>Ctrl / ⌘ + /</kbd>
                        </button>
                    </div>}
                    {messages.map((message, index) => preparation && busy && index === messages.length - 1 && message.role === 'assistant'
                        ? <StockChatPreparation key={message.id ?? index} {...preparation}/> : <div key={message.id ?? index} className={`stock-discussion-message-row ${message.role}`}>
                        <Message isError={message.isError} errorMessage={message.isError ? message.content : undefined} role={message.role} content={message.content} timestamp={message.timestamp ?? ''}
                            isStreaming={busy && index === messages.length - 1 && message.role === 'assistant'}
                            attachments={message.attachments} articleSources={message.articleSources} model={message.model} stats={message.stats} activityLog={message.activityLog} toolStatus={message.toolStatus}
                            userFooterAction={message.role === 'user' && message.content.trim() && (
                                <button type="button" className="msg-copy-btn stock-discussion-save-question"
                                    aria-label={t('stockAnalysis.savedQuestions.saveQuestion')}
                                    onClick={() => {setSavedQuestionDraft(message.content); setSavedQuestionsOpen(true);}}>
                                    <Bookmark size={15} aria-hidden="true"/>
                                </button>
                            )}/>

                    </div>)}
                </div>
                {error && <p className="stock-discussion-error" role="alert">{tr('error')}</p>}
                <form className="stock-discussion-composer" data-empty-scope={emptyGroupScope} onSubmit={event => {event.preventDefault(); void send();}}>
                    <div className="stock-discussion-context-settings">
                        <StockPromptQuick prompts={prompts} visible={isVisible} input={textarea}/>
                        {!basicOnly && <StockContextPeriod onRequestDates={onRequestDates} groupScope={groups !== undefined} market={market} rows={priceRows} days={preferences.days} range={contextRange} lastRange={preferences.lastRange} onRangeChange={setContextRange}
                            onDaysChange={days => setPreferences(current => ({...current, days}))} disabled={busy}/>}
                        {tradePrices && <div className="stock-discussion-option">
                            <span>{priceLabel}</span>
                            <ToggleSwitch label={priceLabel} checked={includePrices} disabled={busy || attachingChart} onChange={includePrices => setPreferences(current => ({...current, [pricePreference]: includePrices}))}/>
                        </div>}
                        <Tooltip content={basicHint} multiline align="start">
                            <div className="stock-discussion-option">
                                <span>{tr('basicMode')}</span>
                                <ToggleSwitch label={basicHint} checked={basicOnly} disabled={busy || attachingChart} onChange={basicMode => setPreferences(current => ({...current, basicMode}))}/>
                            </div>
                        </Tooltip>

                        <button type="button" className="stock-discussion-header-action stock-question-list-button" aria-label={t('stockAnalysis.savedQuestions.title')} data-tooltip-disabled="" disabled={busy} onClick={() => {setSavedQuestionDraft(null); setSavedQuestionsOpen(true);}}>
                            <MessageSquareText size={16} aria-hidden="true"/></button>
                    </div>
                    {chartError && <p role="alert" className="stock-discussion-error">{tr('chartAttachError')}</p>}
                    <input type="file" hidden accept={DOCUMENT_FILE_ACCEPT} multiple ref={draftAttachments.fileInputRef}
                        disabled={busy} onChange={draftAttachments.handleFileSelect}/>
                    <McpPromptInput preview={(draftAttachments.isConverting || chartAttachment || draftAttachments.images.length > 0 || draftAttachments.fileAttachments.length > 0) && <>
                        {draftAttachments.isConverting && <ImageConversionStatus/>}
                        <AttachmentPreview disabled={busy} images={draftAttachments.images} fileAttachments={draftAttachments.fileAttachments} pastedTexts={[]}
                            modelType="chat" onRemoveImage={draftAttachments.removeImage} onRemoveFile={draftAttachments.removeFileAttachment}
                            onRemovePastedText={() => {}} onImageClick={index => setPreviewIndex(index)}/>
                        {chartAttachment && <div className="attachment-preview-list">
                        <ImageAttachmentPreview src={`/api/images/${encodeURIComponent(chartAttachment.filename!)}`}
                            alt={chartAttachment.original_name ?? stock.symbol} disabled={busy}
                            onOpen={() => setPreviewIndex(draftAttachments.images.length)} onRemove={() => {setChartAttachment(null); setPreviewIndex(null);}}/></div>}
                    </>} id={`${id}-input`} aria-label={questionPlaceholder} placeholder={questionPlaceholder}
                        value={question} onChange={setQuestion} maxLength={4000} disabled={busy} rows={1} textareaRef={textarea}
                        selectedServers={selectedServers} onSelectedServersChange={setSelectedServers}
                        scopeHelp={tr('toolScopeHelp')}
                        onKeyDown={event => {
                            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                                event.preventDefault(); void send();
                            }
                        }}
                        actions={<>
                            <button type="button" className="stock-discussion-attach-button" aria-label={t('inputMenu.addFiles')}
                                disabled={busy} onClick={() => draftAttachments.fileInputRef.current?.click()}>
                                <Paperclip size={18} aria-hidden="true"/>
                            </button>
                            {(!groups || captureChart) && <button type="button" className="stock-discussion-attach-button" aria-label={tr('attachChart')} data-tooltip-disabled=""
                                disabled={busy || attachingChart || !captureChart} onClick={() => {void attachChart();}}>
                                <span className="stock-discussion-attach-icon" aria-hidden="true">
                                    <ChartColumnIncreasing size={18}/><Plus className="stock-discussion-attach-plus" size={9} strokeWidth={2.5}/>
                                </span>
                            </button>}
                            {supportsFinancials && <div className="stock-discussion-option">
                                <span className="stock-discussion-financials-label">{tr('includeFinancials')}</span>
                                <ToggleSwitch label={tr('includeFinancials')} checked={preferences.includeFinancials} disabled={busy}
                                    onChange={includeFinancials => setPreferences(current => ({...current, includeFinancials}))}/>
                            </div>}
                            {busy ? <button className="stock-discussion-send stock-discussion-stop" type="button" aria-label={tr('stop')}
                                onClick={() => {controller.current?.abort(); controller.current = null; setBusy(false); setPreparation(null);}}><Square size={12} fill="currentColor" strokeWidth={0} aria-hidden="true"/></button>
                                : <button className="stock-discussion-send" type="submit" disabled={draftAttachments.isConverting || prompts.pending || !question.trim() || emptyGroupScope || attachingChart} aria-label={tr('send')}><ArrowUp size={18}/></button>}
                        </>}/>

                </form>

        </div>
        {prompts.panel === 'settings' && <StockPromptSettings prompts={prompts}/>}
        {zipConfirmation && <ConfirmModal title={t('zipLimit.title')}
            description={t('zipLimit.description', {name: zipConfirmation.original_name, total: zipConfirmation.total_eligible, limit: zipConfirmation.default_limit})}
            options={[{label: t('zipLimit.useDefault', {count: zipConfirmation.default_limit}), value: 'default'},
                {label: t('zipLimit.useAll', {count: zipConfirmation.total_eligible}), value: 'all'}]}
            onSelect={value => resolveZip(value === 'all' ? zipConfirmation.total_eligible : zipConfirmation.default_limit)}
            onClose={() => resolveZip(zipConfirmation.default_limit)}/>}
        {previewIndex !== null && <AttachmentImageViewer files={draftAttachments.images}
            additionalImages={chartAttachment ? [{src: `/api/images/${encodeURIComponent(chartAttachment.filename!)}`, alt: chartAttachment.original_name}] : []}
            currentIndex={previewIndex} onIndexChange={setPreviewIndex} onClose={() => setPreviewIndex(null)}/>}
        {savedQuestionsOpen && <StockSavedQuestionsDialog scope={groups ? 'groups' : 'stock'} draft={savedQuestionDraft ?? question} createOnOpen={savedQuestionDraft !== null}
            onClose={() => setSavedQuestionsOpen(false)} onSelect={value => {
                setQuestion(value); setSavedQuestionsOpen(false);
                requestAnimationFrame(() => textarea.current?.focus());
            }}/>}
        {historyOpen && <StockChatHistory key={stock.symbol} symbol={stock.symbol} name={stock.name}
            onDeleted={() => {setConversationId(crypto.randomUUID()); setMessages([]); setError(false);}} onClose={() => setHistoryOpen(false)}
            onSelect={(id, restoredMessages) => {draftAttachments.clearAll(); setPreviewIndex(null); setChartAttachment(null); setChartError(false); setConversationId(id); setMessages(restoredMessages); setQuestion(''); setError(false); setHistoryOpen(false);}}
/>}
    </aside>;
}
