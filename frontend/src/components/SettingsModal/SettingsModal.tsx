import useVyvowTokenStatus from '../../hooks/useVyvowTokenStatus';
import {restoreProjectionCache} from '../CalcStudio/projectionPersistence';
import {getKokoroVoiceLanguage, KOKORO_LANGUAGE_DEFAULTS, resolveConfiguredKokoroVoice} from '../../services/tts/kokoroVoice';
import {ensureJapaneseTtsDictionary, JapaneseTtsDictionaryCancelledError} from '../../services/tts/japaneseTtsDictionary';
import {formatLocalizedNumber} from '../../utils/localizedNumber';
import {getVoicePreviewText} from '../../services/tts/voicePreview';
import {microsoftRequest} from '../../services/microsoftWorkspace';
import MicrosoftWorkspaceSection from './MicrosoftWorkspaceSection';
import React, {useCallback, useEffect, useId, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {Cloud, Server, Volume2, Square, Pencil, SlidersHorizontal, CalendarClock} from 'lucide-react';
import {api, LLM_LOGGING_CHANGED} from '../../services/api';
import {toast} from '../common/ToastNotifications/ToastNotifications';
import {fetchTtsSettings, updateTtsCache, DEFAULT_TTS_SETTINGS, loadTtsSettings, TTS_SETTINGS_CHANGED, TTS_RATE_OPTIONS} from '../../services/tts/ttsSettings';
import type {TtsSettings} from '../../services/tts/ttsSettings';
import {changeLanguage, SUPPORTED_LANGUAGES} from '../../i18n';
import {changeTheme, getStoredTheme} from '../../services/theme';
import type {AppTheme} from '../../services/theme';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import {getTopmostModalOverlay} from '../common/ModalOverlay/modalStack';
import {Tooltip} from '../common/Tooltip/Tooltip';
import './SettingsModal.css';
import '../RememberModal/RememberModal.css';
import McpServersSection from './McpServersSection';
import SkillsSection from './SkillsSection';
import PromptProcessingSection, {type PromptNavigationGuard} from './PromptProcessing/PromptProcessingSection';
import PluginsSection from './PluginsSection';
import VyvowTokenSection from './VyvowTokenSection';
import ScheduledTasksSection from './ScheduledTasks/ScheduledTasksSection';
import ExternalDataSection from './ExternalDataSection';
import ApiServerSection from './ApiServerSection';
import UserMemorySection from './UserMemorySection';
import {refreshSkills} from '../../services/skills';
import CustomSelect from '../CustomSelect/CustomSelect';
import {refreshGoogleWorkspaceStatus} from '../../services/googleWorkspaceStatus';
import {getUserProfile, updateUserProfile} from '../../services/userProfile';
import {getKokoroAvailability} from '../../services/tts/kokoroStatus';
import {translateBackendError} from '../../utils/apiError';
import {OPEN_GOOGLE_DRIVE_EVENT} from '../../types/googleWorkspace';

interface IndexStat {
    index: string;
    doc_count: number;
    selected: boolean;
}

interface RestoreResult {
    index: string;
    inserted: number;
    skipped: number;
    error?: string;
}

interface BackupPreviewIndex {
    name: string;
    count: number;
}

interface BackupPreview {
    indices: BackupPreviewIndex[];
    file_count: number;
    plugins?: {
        id: string;
        name: string;
        version: string;
        installed: boolean;
        data_indices?: string[];
    }[];
}

interface DriveExportResult {
    provider: 'google' | 'microsoft';
    service: string;
    fileName: string;
    folderId: string;
    accountId?: string;
}

const BACKUP_SETTINGS_INDICES = new Set([
    'system_settings',
    'integration_settings',
    'google_workspace_settings',
    'external_data_settings',
]);

interface SettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    initialTab?: string;
    initialMcpServerId?: string;
}

type Tab = 'scheduledTasks' | 'backup' | 'general' | 'runtime' | 'apiServer' | 'google' | 'microsoft' | 'api' | 'externalData' | 'plugins' | 'skills' | 'profile' | 'memory' | 'promptProcessing';

type RuntimeSettings = Record<string, number | null>;
const DEFAULT_SETTINGS_TAB: Tab = 'general';
const DEFAULT_RUNTIME_SETTINGS: RuntimeSettings = {bge_num_ctx: 8192, document_chunk_size: 1200, document_chunk_overlap: 150};
const toRuntimeInputValues = (settings: RuntimeSettings): Record<string, string> => Object.fromEntries(
    Object.entries(settings).map(([key, value]) => [key, value === null ? '' : String(value)])
);
const RUNTIME_SETTING_SECTIONS = [
    {key: 'embedding', fields: ['bge_num_ctx']},
    {key: 'chunking', fields: ['document_chunk_size', 'document_chunk_overlap']},
] as const;
const RUNTIME_FIELD_CONSTRAINTS: Record<string, {min: number; max?: number; step: number}> = {
    bge_num_ctx: {min: 1, max: 8192, step: 1},
    document_chunk_size: {min: 100, max: 100000, step: 1}, document_chunk_overlap: {min: 0, max: 99999, step: 1},
};

const normalizeRuntimeSetting = (key: string, value: number): number => {
    const constraint = RUNTIME_FIELD_CONSTRAINTS[key];
    const bounded = Math.max(constraint.min, constraint.max === undefined ? value : Math.min(value, constraint.max));
    return constraint.step === 1 ? Math.round(bounded) : bounded;
};

const VOICE_LIST = [
    {name: 'Samantha', descKey: 'usF'},
    {name: 'Tom', descKey: 'usM'},
    {name: 'Kate', descKey: 'ukF'},
    {name: 'Daniel', descKey: 'ukM'},
];

// Kokoro voice prefix → description key mapping
const KOKORO_PREFIX_DESC: Record<string, string> = {
    af: 'usF', am: 'usM', bf: 'ukF', bm: 'ukM',
    jf: 'jpF', jm: 'jpM', zf: 'cnF', zm: 'cnM',
    ef: 'esF', em: 'esM', ff: 'frF',
    hf: 'hiF', hm: 'hiM', if: 'itF', im: 'itM',
    pf: 'brF', pm: 'brM',
};

const KOKORO_VOICES: { value: string; name: string; lang: string }[] = [
    {value: 'af_heart', name: 'Heart', lang: '🇺🇸'},
    {value: 'af_alloy', name: 'Alloy', lang: '🇺🇸'},
    {value: 'af_aoede', name: 'Aoede', lang: '🇺🇸'},
    {value: 'af_bella', name: 'Bella', lang: '🇺🇸'},
    {value: 'af_jessica', name: 'Jessica', lang: '🇺🇸'},
    {value: 'af_nicole', name: 'Nicole', lang: '🇺🇸'},
    {value: 'af_nova', name: 'Nova', lang: '🇺🇸'},
    {value: 'af_river', name: 'River', lang: '🇺🇸'},
    {value: 'af_sarah', name: 'Sarah', lang: '🇺🇸'},
    {value: 'af_sky', name: 'Sky', lang: '🇺🇸'},
    {value: 'am_adam', name: 'Adam', lang: '🇺🇸'},
    {value: 'am_echo', name: 'Echo', lang: '🇺🇸'},
    {value: 'am_eric', name: 'Eric', lang: '🇺🇸'},
    {value: 'am_liam', name: 'Liam', lang: '🇺🇸'},
    {value: 'am_michael', name: 'Michael', lang: '🇺🇸'},
    {value: 'am_onyx', name: 'Onyx', lang: '🇺🇸'},
    {value: 'bf_emma', name: 'Emma', lang: '🇬🇧'},
    {value: 'bf_isabella', name: 'Isabella', lang: '🇬🇧'},
    {value: 'bm_george', name: 'George', lang: '🇬🇧'},
    {value: 'bm_lewis', name: 'Lewis', lang: '🇬🇧'},
    {value: 'jf_alpha', name: 'Alpha', lang: '🇯🇵'},
    {value: 'jf_gongitsune', name: 'Gongitsune', lang: '🇯🇵'},
    {value: 'jf_nezumi', name: 'Nezumi', lang: '🇯🇵'},
    {value: 'jf_tebukuro', name: 'Tebukuro', lang: '🇯🇵'},
    {value: 'jm_kumo', name: 'Kumo', lang: '🇯🇵'},
    {value: 'zf_xiaobei', name: 'Xiaobei', lang: '🇨🇳'},
    {value: 'zf_xiaoni', name: 'Xiaoni', lang: '🇨🇳'},
    {value: 'zf_xiaoxiao', name: 'Xiaoxiao', lang: '🇨🇳'},
    {value: 'zf_xiaoyi', name: 'Xiaoyi', lang: '🇨🇳'},
    {value: 'zm_yunjian', name: 'Yunjian', lang: '🇨🇳'},
    {value: 'zm_yunxi', name: 'Yunxi', lang: '🇨🇳'},
    {value: 'zm_yunxia', name: 'Yunxia', lang: '🇨🇳'},
    {value: 'zm_yunyang', name: 'Yunyang', lang: '🇨🇳'},
    {value: 'ef_dora', name: 'Dora', lang: '🇪🇸'},
    {value: 'em_alex', name: 'Alex', lang: '🇪🇸'},
    {value: 'em_santa', name: 'Santa', lang: '🇪🇸'},
    {value: 'ff_siwis', name: 'Siwis', lang: '🇫🇷'},
    {value: 'hf_alpha', name: 'Alpha', lang: '🇮🇳'},
    {value: 'hf_beta', name: 'Beta', lang: '🇮🇳'},
    {value: 'hm_omega', name: 'Omega', lang: '🇮🇳'},
    {value: 'hm_psi', name: 'Psi', lang: '🇮🇳'},
    {value: 'if_sara', name: 'Sara', lang: '🇮🇹'},
    {value: 'im_nicola', name: 'Nicola', lang: '🇮🇹'},
    {value: 'pf_dora', name: 'Dora', lang: '🇧🇷'},
    {value: 'pm_alex', name: 'Alex', lang: '🇧🇷'},
    {value: 'pm_santa', name: 'Santa', lang: '🇧🇷'},
];

const SettingsModal: React.FC<SettingsModalProps> = ({isOpen, onClose, initialTab, initialMcpServerId}) => {
    const {t, i18n} = useTranslation('settings');
    const toggleIdPrefix = useId();
    const isKoreanLanguage = (i18n.resolvedLanguage || i18n.language).split('-')[0] === 'ko';
    const getBackupIndexHelp = (indexName: string) => {
        if (indexName === 'scheduled_tasks') return t('scheduledTasks.backupHelp');
        const baseIndexName = indexName
            .replace(/_all$/, '')
            .replace(/_(ko|en|ja|zh|th|vi|es|fr|und)$/, '');
        const summary = t(`backup.indexHelp.${baseIndexName}`, {
            defaultValue: t('backup.indexHelpDefault', {name: indexName}),
        });
        const restoreBehavior = t(
            BACKUP_SETTINGS_INDICES.has(indexName)
                ? 'backup.indexSettingsBehavior'
                : 'backup.indexDataBehavior',
        );
        return `${summary}\n\n${restoreBehavior}`;
    };

    const [tab, setTab] = useState<Tab>(
        initialTab === 'plugins' ? DEFAULT_SETTINGS_TAB : (initialTab as Tab) || DEFAULT_SETTINGS_TAB
    );
    const [isPluginTabVisible, setIsPluginTabVisible] = useState(false);
    const hasVyvowToken = useVyvowTokenStatus(isOpen);
    const [isVyvowTokenVisible, setIsVyvowTokenVisible] = useState(false);

    useEffect(() => {
        if (!isKoreanLanguage && tab === 'externalData') setTab(DEFAULT_SETTINGS_TAB);
    }, [isKoreanLanguage, tab]);

    const promptNavigationGuard = useRef<PromptNavigationGuard | null>(null);
    const registerPromptNavigationGuard = useCallback((guard: PromptNavigationGuard | null) => {
        promptNavigationGuard.current = guard;
    }, []);
    const requestNavigation = useCallback((proceed: () => void) => {
        if (promptNavigationGuard.current) promptNavigationGuard.current(proceed);
        else proceed();
    }, []);

    const handleClose = useCallback(() => {
        requestNavigation(() => {
            setTab(DEFAULT_SETTINGS_TAB);
            setIsPluginTabVisible(false);
            setIsVyvowTokenVisible(false);
            onClose();
        });
    }, [onClose, requestNavigation]);

    // initialTab이 바뀌면 탭 동기화, 없으면 일반으로 리셋
    useEffect(() => {
        if (!isOpen) return;
        setIsPluginTabVisible(false);
        setIsVyvowTokenVisible(false);
        setTab(initialTab === 'plugins' ? DEFAULT_SETTINGS_TAB : (initialTab as Tab) || DEFAULT_SETTINGS_TAB);
    }, [isOpen, initialTab]);

    const handlePluginTabUnlock = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        if (!event.metaKey || !event.shiftKey) return;
        event.preventDefault();
        event.stopPropagation();
        setIsPluginTabVisible(true);
    }, []);

    // 기존 설치에서는 화면 언어가 localStorage에만 남아 있을 수 있다. 설정을 열 때
    // 현재 i18n 언어를 ES의 기준값으로 동기화해 확장 프로그램도 같은 값을 읽게 한다.
    useEffect(() => {
        if (!isOpen) return;
        const language = i18n.language.split('-')[0];
        fetch('/api/extension/language', {
            method: 'PUT',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({language}),
        }).catch(() => {});
    }, [isOpen, i18n.language]);

    // 백업 탭
    const [stats, setStats] = useState<IndexStat[]>([]);
    const [statsLoading, setStatsLoading] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [importing, setImporting] = useState(false);
    const [restoreResult, setRestoreResult] = useState<RestoreResult[] | null>(null);
    const [restoreError, setRestoreError] = useState('');
    const [includeFiles, setIncludeFiles] = useState(true); // 원본 문서 포함 여부
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [restoreFile, setRestoreFile] = useState<File | null>(null);
    const [backupPreview, setBackupPreview] = useState<BackupPreview | null>(null);
    const [restoreIndices, setRestoreIndices] = useState<string[]>([]);
    const [restoreFiles, setRestoreFiles] = useState(false);
    const [previewLoading, setPreviewLoading] = useState(false);
    const [googleDriveAvailable, setGoogleDriveAvailable] = useState(false);
    const [exportingDrive, setExportingDrive] = useState(false);
    const [backupServiceName, setBackupServiceName] = useState('Google Drive');
    const [driveBackupAccounts, setDriveBackupAccounts] = useState<Array<{id: string; email?: string; provider: 'google' | 'microsoft'; accountId: string}>>([]);
    const [activeDriveBackupAccountId, setActiveDriveBackupAccountId] = useState('');
    const [showDriveAccountSelection, setShowDriveAccountSelection] = useState(false);
    const [selectedDriveBackupAccountId, setSelectedDriveBackupAccountId] = useState('');
    const [driveExportResult, setDriveExportResult] = useState<DriveExportResult | null>(null);

    // 일반 설정 탭
    const [llmLogging, setLlmLogging] = useState(false);
    useEffect(() => {
        const syncLogging = (event: Event) => setLlmLogging((event as CustomEvent<boolean>).detail);
        window.addEventListener(LLM_LOGGING_CHANGED, syncLogging);
        return () => window.removeEventListener(LLM_LOGGING_CHANGED, syncLogging);
    }, []);
    const [theme, setTheme] = useState<AppTheme>(getStoredTheme);
    const [toolLogging, setToolLogging] = useState(false);
    const [debugLogging, setDebugLogging] = useState(false);
    const [debugLoggingRestarting, setDebugLoggingRestarting] = useState(false);
    const [runtimeSettings, setRuntimeSettings] = useState<RuntimeSettings>(DEFAULT_RUNTIME_SETTINGS);
    const [runtimeInputValues, setRuntimeInputValues] = useState<Record<string, string>>(
        toRuntimeInputValues(DEFAULT_RUNTIME_SETTINGS)
    );
    const [runtimeSaving, setRuntimeSaving] = useState(false);
    const [runtimeSaved, setRuntimeSaved] = useState(false);
    const [runtimeSavedField, setRuntimeSavedField] = useState<string | null>(null);
    const runtimeSavedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const saveRuntimeSettings = async (settings: RuntimeSettings, savedField?: string) => {
        setRuntimeSaving(true);
        setRuntimeSaved(false);
        setRuntimeSavedField(null);
        try {
            const savedSettings = await api.setRuntimeSettings(settings);
            setRuntimeSettings(savedSettings);
            setRuntimeInputValues(toRuntimeInputValues(savedSettings));
            if (savedField) {
                setRuntimeSavedField(savedField);
            } else {
                setRuntimeSaved(true);
            }
            if (runtimeSavedTimerRef.current) clearTimeout(runtimeSavedTimerRef.current);
            runtimeSavedTimerRef.current = setTimeout(() => {
                setRuntimeSaved(false);
                setRuntimeSavedField(null);
            }, 1500);
        } finally {
            setRuntimeSaving(false);
        }
    };

    const restoreDefaultRuntimeSettings = async () => {
        const defaults = {...DEFAULT_RUNTIME_SETTINGS};
        setRuntimeSettings(defaults);
        setRuntimeInputValues(toRuntimeInputValues(defaults));
        await saveRuntimeSettings(defaults);
    };

    // 부팅 시 자동 시작
    const [autoStart, setAutoStart] = useState(false);
    const isElectron = typeof window !== 'undefined' && !!window.ragAPI?.setLoginItem;

    useEffect(() => {
        if (!isElectron || !isOpen) return;
        window.ragAPI?.getLoginItem?.().then(v => {
            setAutoStart(v);
        });
    }, [isElectron, isOpen]);

    const [ttsLanguage, setTtsLanguage] = useState('en');
    const ttsLanguageNames = new Intl.DisplayNames([i18n.language], {type: 'language'});
    const ttsLanguageOptions = Object.keys(KOKORO_LANGUAGE_DEFAULTS).map(value => ({
        value, label: ttsLanguageNames.of(value === 'pt' ? 'pt-BR' : value) ?? value,
    }));
    // TTS 설정
    const [ttsDraft, setTtsDraft] = useState<TtsSettings>(DEFAULT_TTS_SETTINGS);

    useEffect(() => {
        const syncTts = () => setTtsDraft(loadTtsSettings());
        window.addEventListener(TTS_SETTINGS_CHANGED, syncTts);
        return () => window.removeEventListener(TTS_SETTINGS_CHANGED, syncTts);
    }, []);

    // TTS 설정을 즉시 상태 반영 + 서버 저장 + 캐시 갱신 (일반 탭은 즉시 적용)
    const applyTts = (next: TtsSettings) => {
        setTtsDraft(next);
        updateTtsCache(next);
        api.setTtsSettings(next).catch(() => {/* 저장 실패는 무시(캐시/상태는 유지) */
        });
    };

    // 슬라이더 드래그 종료 시 현재 상태를 저장 (최신값 보장 위해 updater로 읽음)
    const commitTts = () => {
        setTtsDraft(cur => {
            updateTtsCache(cur);
            api.setTtsSettings(cur).catch(() => {
            });
            return cur;
        });
    };
    const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
    const [installedVoiceNames, setInstalledVoiceNames] = useState<Set<string>>(new Set());
    const [ttsPreviewPlaying, setTtsPreviewPlaying] = useState(false);
    const [voiceInstallHint, setVoiceInstallHint] = useState(false);
    const [kokoroAvailable, setKokoroAvailable] = useState<boolean | null>(null);
    const previewAudioRef = useRef<AudioContext | null>(null);
    const previewSourceRef = useRef<AudioBufferSourceNode | null>(null);


    // AI 프로필 분석
    const [profileMaxLength, setProfileMaxLength] = useState('200');
    const [existingProfile, setExistingProfile] = useState<string | null>(null);
    const [existingNickname, setExistingNickname] = useState('');
    const [profileResponseStyle, setProfileResponseStyle] = useState('default');
    const [profileStyleSaving, setProfileStyleSaving] = useState(false);
    const [nicknameEdit, setNicknameEdit] = useState('');
    const [nicknameEditing, setNicknameEditing] = useState(false);
    const [nicknameSaving, setNicknameSaving] = useState(false);

    useEffect(() => { setNicknameEditing(false); }, [isOpen]);
    const [profileLoading, setProfileLoading] = useState(true);
    const [profileMode, setProfileMode] = useState<'view' | 'edit' | 'analyze'>('view');
    const [profileEditText, setProfileEditText] = useState('');
    const [profileSaving, setProfileSaving] = useState(false);
    const [profileState, setProfileState] = useState({
        status: '', current: 0, total: 0, currentTitle: '', done: false, error: '', profile: '', analysisCursor: '',
    });
    const profileAbortRef = useRef<(() => void) | null>(null);
    useEffect(() => {
        if (isOpen) {
            void loadStats();
            void refreshSkills().catch(() => {});
            setRestoreResult(null);
            setRestoreError('');
            api.getLlmLogging().then(r => {
                setLlmLogging(r.llm_logging);
            }).catch(() => {
            });
            api.getToolLogging().then(r => {
                setToolLogging(r.tool_logging);
            }).catch(() => {
            });
            api.getDebugLogging().then(r => {
                setDebugLogging(r.debug_logging);
            }).catch(() => {
            });
            api.getRuntimeSettings().then(r => {
                const loadedSettings = {...DEFAULT_RUNTIME_SETTINGS, ...r};
                setRuntimeSettings(loadedSettings);
                setRuntimeInputValues(toRuntimeInputValues(loadedSettings));
            }).catch(() => {});

            // TTS 설정 ES에서 로드
            fetchTtsSettings().then(s => setTtsDraft(s));

            // 영어 음성 목록
            const loadVoices = () => {
                const all = window.speechSynthesis?.getVoices() ?? [];
                const installed = new Set(all.map(v => v.name));
                setInstalledVoiceNames(installed);
                const enVoices = all.filter(v => VOICE_LIST.some(c => c.name === v.name));
                setAvailableVoices(enVoices);
                setTtsDraft(prev => {
                    if (!prev.enVoiceURI && enVoices.length > 0) {
                        const samantha = enVoices.find(v => v.name === 'Samantha') ?? enVoices[0];
                        return {...prev, enVoiceURI: samantha.voiceURI};
                    }
                    return prev;
                });
            };
            loadVoices();
            window.speechSynthesis?.addEventListener('voiceschanged', loadVoices);

            // Kokoro 사용 가능 여부 확인
            void getKokoroAvailability().then(setKokoroAvailable);

            // 프로필 로드
            setProfileLoading(true);
            setProfileMode('view');
            getUserProfile()
                .then(data => {
                    setExistingProfile(data?.profile || null);
                    setExistingNickname(data?.nickname || '');
                    setProfileResponseStyle(data?.response_style || 'default');
                })
                .catch(() => {
                    setExistingProfile(null);
                    setExistingNickname('');
                    setProfileResponseStyle('default');
                })
                .finally(() => setProfileLoading(false));

            return () => {
                window.speechSynthesis?.removeEventListener('voiceschanged', loadVoices);
                profileAbortRef.current?.();
            };
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const h = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                const eventOverlay = e.target instanceof Element
                    ? e.target.closest('.app-modal-overlay')
                    : null;
                if (eventOverlay && !eventOverlay.classList.contains('settings-overlay')) return;
                // 설정 내부의 데이터 보기 등 자식 모달이 열려 있으면 자식만 ESC를 처리한다.
                if (document.querySelector('.settings-overlay .app-modal-overlay')) return;
                const topmostOverlay = getTopmostModalOverlay();
                // 설정 위에 자식 모달이 열려 있으면 해당 모달이 ESC를 처리한다.
                if (!topmostOverlay?.classList.contains('settings-overlay')) return;
                e.preventDefault();
                if (showDriveAccountSelection) {
                    e.stopImmediatePropagation();
                    setShowDriveAccountSelection(false);
                    return;
                }
                // 복원 선택 중에는 ESC로 부모 설정창까지 닫히지 않도록 한다.
                if (backupPreview) {
                    e.stopImmediatePropagation();
                    return;
                }
                handleClose();
            }
        };
        // capture 단계에서 처리해야 다른 전역 ESC 핸들러보다 먼저 차단할 수 있다.
        window.addEventListener('keydown', h, true);
        return () => window.removeEventListener('keydown', h, true);
    }, [isOpen, handleClose, backupPreview, showDriveAccountSelection]);

    // 백업 탭 진입 시 Google Drive 사용 가능 여부를 최신 상태로 확인
    useEffect(() => {
        if (isOpen && tab === 'backup') {
            Promise.allSettled([refreshGoogleWorkspaceStatus(), microsoftRequest('/status')]).then(([google, microsoft]) => {
                const connected = [
                    ...(google.status === 'fulfilled' ? google.value.accounts.filter(a => a.authenticated).map(a => ({...a, accountId: a.id, id: `google:${a.id}`, provider: 'google' as const})) : []),
                    ...(microsoft.status === 'fulfilled' ? microsoft.value.accounts.filter(a => a.authenticated).map(a => ({...a, accountId: a.id, id: `microsoft:${a.id}`, provider: 'microsoft' as const})) : []),
                ];
                setDriveBackupAccounts(connected);
                setGoogleDriveAvailable(connected.length > 0);
                setActiveDriveBackupAccountId(connected[0]?.id || '');
                setSelectedDriveBackupAccountId(connected[0]?.id || '');
            });
        }
    }, [isOpen, tab]);

    const DEFAULT_UNSELECTED = new Set(['rag_documents', 'rag_history', 'chat_file_chunks']);

    const loadStats = async () => {
        setStatsLoading(true);
        try {
            const res = await fetch('/api/backup/stats');
            const data = await res.json();
            setStats(Object.entries(data.stats || {}).map(([index, doc_count]) => ({
                index,
                doc_count: doc_count as number,
                selected: !DEFAULT_UNSELECTED.has(index)
            })));
        } catch {
            setStats([]);
        } finally {
            setStatsLoading(false);
        }
    };

    const toggleIndex = (index: string) => setStats(prev => prev.map(s => s.index === index ? {
        ...s,
        selected: !s.selected
    } : s));
    const toggleAll = () => {
        const all = stats.every(s => s.selected);
        setStats(prev => prev.map(s => ({...s, selected: !all})));
    };
    const selectedIndices = stats.filter(s => s.selected).map(s => s.index);
    const allSelected = stats.length > 0 && stats.every(s => s.selected);
    const isBackupExporting = exporting || exportingDrive;

    const handleExport = async () => {
        if (isBackupExporting) return;
        if (!selectedIndices.length) {
            toast.warning(t('backup.selectIndicesAlert'));
            return;
        }
        setExporting(true);
        try {
            const res = await fetch('/api/backup/export', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({indices: selectedIndices, include_files: includeFiles})
            });
            if (!res.ok) throw new Error(t('setup:exportFailed'));
            const blob = await res.blob();
            const now = new Date(), pad = (n: number) => String(n).padStart(2, '0');
            const ts = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
            const a = document.createElement('a');
            const downloadUrl = URL.createObjectURL(blob);
            a.href = downloadUrl;
            // 파일 포함이면 zip, 아니면 json
            a.download = includeFiles ? `vyact_backup_${ts}.zip` : `vyact_backup_${ts}.json`;
            a.click();
            URL.revokeObjectURL(downloadUrl);
        } catch (e) {
            toast.error(t('backup.exportFailed', {error: String(e)}));
        } finally {
            setExporting(false);
        }
    };

    const handleExportToDrive = async (accountId?: string) => {
        if (isBackupExporting) return;
        if (!selectedIndices.length) {
            toast.warning(t('backup.selectIndicesAlert'));
            return;
        }
        if (!accountId && driveBackupAccounts.length > 1) {
            setSelectedDriveBackupAccountId(activeDriveBackupAccountId || driveBackupAccounts[0].id);
            setShowDriveAccountSelection(true);
            return;
        }
        const targetAccountId = accountId || driveBackupAccounts[0]?.id || activeDriveBackupAccountId;
        const targetAccount = driveBackupAccounts.find(account => account.id === targetAccountId);
        if (!targetAccount) return;
        setShowDriveAccountSelection(false);
        setDriveExportResult(null);
        const service = targetAccount.provider === 'microsoft' ? 'OneDrive' : 'Google Drive';
        setBackupServiceName(service);
        setExportingDrive(true);
        try {
            const res = await fetch('/api/backup/export-to-drive', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({
                    indices: selectedIndices,
                    include_files: includeFiles,
                    account_id: targetAccount.accountId,
                    provider: targetAccount.provider,
                })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.code ? translateBackendError(data.code, data.params) : t('main:backendErrors.request_failed'));
            setDriveExportResult({
                fileName: data.file_name,
                folderId: data.folder_id,
                accountId: targetAccount.accountId,
                provider: targetAccount.provider,
                service,
            });
        } catch (e) {
            toast.error(t('backup.exportDriveFailed', {error: String(e), service}), undefined, undefined, true);
        } finally {
            setExportingDrive(false);
        }
    };

    const handleFileSelection = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (fileInputRef.current) fileInputRef.current.value = '';
        setPreviewLoading(true);
        setRestoreResult(null);
        setRestoreError('');
        try {
            const formData = new FormData();
            formData.append('file', file);
            const res = await fetch('/api/backup/preview', {method: 'POST', body: formData});
            const data = await res.json();
            if (!res.ok) throw new Error(data.code ? translateBackendError(data.code, data.params) : t('backup.previewFailed'));
            const preview = data as BackupPreview;
            setRestoreFile(file);
            setBackupPreview(preview);
            setRestoreIndices(preview.indices.filter(({name}) => !BACKUP_SETTINGS_INDICES.has(name)).map(({name}) => name));
            setRestoreFiles(preview.file_count > 0);
        } catch (e) {
            setRestoreError(String(e));
        } finally {
            setPreviewLoading(false);
        }
    };

    const closeRestorePreview = () => {
        if (importing) return;
        setRestoreFile(null);
        setBackupPreview(null);
    };

    const toggleRestoreIndex = (index: string) => {
        if (importing) return;
        setRestoreIndices(current => current.includes(index)
            ? current.filter(name => name !== index)
            : [...current, index]);
    };

    const handleRestore = async () => {
        if (importing || !restoreFile || !backupPreview || !restoreIndices.length) return;
        setImporting(true);
        setRestoreError('');
        try {
            const formData = new FormData();
            formData.append('file', restoreFile);
            formData.append('indices', JSON.stringify(restoreIndices));
            formData.append('restore_files', String(restoreFiles));
            const res = await fetch('/api/backup/import', {method: 'POST', body: formData});
            const data = await res.json();
            if (!res.ok) throw new Error(data.code ? translateBackendError(data.code, data.params) : t('main:backendErrors.request_failed'));
            const detail = data.detail || {};
            if (detail.system_settings && !detail.system_settings.error) await restoreProjectionCache();
            const totalInserted = Object.values(detail).reduce((sum: number, v: any) => sum + (v.inserted ?? 0), 0);
            const totalSkipped = Object.values(detail).reduce((sum: number, v: any) => sum + (v.skipped ?? 0), 0);
            await loadStats();
            const googleMsg = data.google_auth_ok === false ? `\n⚠️ ${t('backup.googleExpired')}` : '';
            const microsoftMsg = data.microsoft_auth_ok === false ? `\n⚠️ ${t('backup.microsoftReconnect')}` : '';
            toast.success(t('backup.restoreCompleteAlert', {
                inserted: totalInserted,
                skipped: totalSkipped,
                googleMsg: googleMsg + microsoftMsg,
            }));
            setTimeout(() => window.location.reload(), 2000);
        } catch (e) {
            setRestoreError(String(e));
            setImporting(false);
        }
    };

    const previewPlayingRef = React.useRef(false);
    const previewRequestRef = useRef(0);
    const previewVoiceRef = useRef<string | null>(null);
    const [previewVoice, setPreviewVoice] = useState<string | null>(null);

    const stopTtsPreview = () => {
        previewRequestRef.current += 1;
        if (previewSourceRef.current) {
            previewSourceRef.current.onended = null;
            try { previewSourceRef.current.stop(); } catch { /* Already stopped. */ }
            previewSourceRef.current = null;
        }
        window.speechSynthesis?.cancel();
        previewPlayingRef.current = false;
        previewVoiceRef.current = null;
        setPreviewVoice(null);
        setTtsPreviewPlaying(false);
    };

    useEffect(() => {
        if (!isOpen) stopTtsPreview();
        return () => stopTtsPreview();
    }, [isOpen]);

    const handleTtsPreview = async (voice?: string) => {
        const shouldStop = previewPlayingRef.current && (!voice || previewVoiceRef.current === voice);
        stopTtsPreview();
        if (shouldStop) return;
        const requestId = previewRequestRef.current;
        const selectedKokoroVoice = voice || resolveConfiguredKokoroVoice(ttsDraft, ttsLanguage) || KOKORO_LANGUAGE_DEFAULTS[ttsLanguage];
        previewPlayingRef.current = true;
        previewVoiceRef.current = selectedKokoroVoice;
        setPreviewVoice(selectedKokoroVoice);
        setTtsPreviewPlaying(true);

        if (kokoroAvailable) {
            // Kokoro 미리 듣기
            try {
                const language = getKokoroVoiceLanguage(selectedKokoroVoice);
                if (language.startsWith('ja') && !await ensureJapaneseTtsDictionary()) {
                    throw new JapaneseTtsDictionaryCancelledError();
                }
                if (requestId !== previewRequestRef.current) return;
                const res = await fetch('/api/tts/kokoro/synthesize', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({
                        text: getVoicePreviewText(language),
                        lang: language,
                        voice: selectedKokoroVoice,
                        speed: ttsDraft.rate,
                    }),
                });
                if (!res.ok) throw new Error('Kokoro API error');
                const buf = await res.arrayBuffer();
                if (!previewAudioRef.current) previewAudioRef.current = new AudioContext();
                const audioBuffer = await previewAudioRef.current.decodeAudioData(buf);
                if (requestId !== previewRequestRef.current) return;
                const source = previewAudioRef.current.createBufferSource();
                source.buffer = audioBuffer;
                const gain = previewAudioRef.current.createGain();
                gain.gain.value = ttsDraft.volume;
                source.connect(gain);
                gain.connect(previewAudioRef.current.destination);
                previewSourceRef.current = source;
                source.onended = () => {
                    if (requestId !== previewRequestRef.current) return;
                    previewPlayingRef.current = false;
                    previewSourceRef.current = null;
                    setTtsPreviewPlaying(false);
                };
                source.start();
            } catch {
                if (requestId !== previewRequestRef.current) return;
                previewPlayingRef.current = false;
                setTtsPreviewPlaying(false);
            }
        } else {
            // Web Speech 미리 듣기 (폴백)
            if (!window.speechSynthesis) {
                previewPlayingRef.current = false;
                setTtsPreviewPlaying(false);
                return;
            }
            const selectedVoice = ttsDraft.enVoiceURI
                ? availableVoices.find(v => v.voiceURI === ttsDraft.enVoiceURI) ?? null
                : null;
            const u = new SpeechSynthesisUtterance(getVoicePreviewText(selectedVoice?.lang ?? 'en-US'));
            u.lang = selectedVoice?.lang ?? 'en-US';
            u.rate = ttsDraft.rate;
            u.volume = ttsDraft.volume;
            if (selectedVoice) u.voice = selectedVoice;
            u.onend = () => {
                previewPlayingRef.current = false;
                setTtsPreviewPlaying(false);
            };
            u.onerror = () => {
                previewPlayingRef.current = false;
                setTtsPreviewPlaying(false);
            };
            window.speechSynthesis.speak(u);
        }
    };

    // ── 프로필 편집/분석 ──
    const profileMaxLengthLimit = Number.parseInt(profileMaxLength, 10) || 200;

    const handleProfileMaxLengthChange = (value: string) => {
        const limit = Number.parseInt(value, 10) || 200;
        setProfileMaxLength(value);
        setProfileEditText(current => current.slice(0, limit));
    };

    const profileEnterEdit = () => {
        setProfileEditText((existingProfile || '').slice(0, profileMaxLengthLimit));
        setProfileMode('edit');
    };

    const saveNickname = async (event: React.FormEvent) => {
        event.preventDefault();
        if (nicknameSaving) return;
        setNicknameSaving(true);
        try {
            const saved = await updateUserProfile({nickname: nicknameEdit.trim()});
            setExistingNickname(saved.nickname);
            setNicknameEditing(false);
        } catch {
            toast.error(t('profile.nicknameSaveFailed'));
        } finally {
            setNicknameSaving(false);
        }
    };

    const profileHandleSave = async () => {
        setProfileSaving(true);
        try {
            await updateUserProfile({
                profile: profileEditText,
                max_length: profileMaxLengthLimit,
            });
            setExistingProfile(profileEditText);
            setProfileMode('view');
        } catch (e) {
            console.error(e);
        } finally {
            setProfileSaving(false);
        }
    };

    const handleProfileResponseStyleChange = async (responseStyle: string) => {
        const previousStyle = profileResponseStyle;
        setProfileResponseStyle(responseStyle);
        setProfileStyleSaving(true);
        try {
            await updateUserProfile({response_style: responseStyle});
            toast.success(t('profile.responseStyleSaved'));
        } catch {
            setProfileResponseStyle(previousStyle);
            toast.error(t('profile.responseStyleSaveFailed'));
        } finally {
            setProfileStyleSaving(false);
        }
    };

    const profileStartAnalyze = () => {
        setProfileMode('analyze');
        setProfileState({
            status: t('profile.connecting'),
            current: 0,
            total: 0,
            currentTitle: '',
            done: false,
            error: '',
            profile: '',
            analysisCursor: ''
        });
        let cancelled = false;
        const run = async () => {
            try {
                const resp = await fetch('/api/remember', {
                    method: 'POST',
                    headers: {'Content-Type': 'application/json'},
                    body: JSON.stringify({max_length: profileMaxLengthLimit, language: i18n.language}),
                });
                const reader = resp.body!.getReader();
                const decoder = new TextDecoder();
                let buf = '';
                profileAbortRef.current = () => reader.cancel();
                while (true) {
                    const {done, value} = await reader.read();
                    if (done || cancelled) break;
                    buf += decoder.decode(value, {stream: true});
                    const parts = buf.split('\n\n');
                    buf = parts.pop() || '';
                    for (const part of parts) {
                        const eventMatch = part.match(/^event: (\w+)/m);
                        const dataMatch = part.match(/^data: (.+)/m);
                        if (!eventMatch || !dataMatch) continue;
                        const event = eventMatch[1];
                        const data = JSON.parse(dataMatch[1]);
                        if (event === 'status') setProfileState(s => ({...s, status: t('profile.analyzing')}));
                        else if (event === 'progress') setProfileState(s => ({
                            ...s,
                            status: t('profile.analyzing'),
                            current: data.current,
                            total: data.total,
                            currentTitle: data.title
                        }));
                        else if (event === 'done') {
                            setProfileState(s => ({
                                ...s,
                                done: true,
                                status: data.processed > 0
                                    ? t('profile.analysisComplete', {count: data.processed})
                                    : t('profile.noNewConversations'),
                                profile: data.profile,
                                analysisCursor: data.analysis_cursor || '',
                                current: data.processed,
                                total: data.processed
                            }));
                        } else if (event === 'error') setProfileState(s => ({...s, error: data.message}));
                    }
                }
            } catch (e: any) {
                if (!cancelled) setProfileState(s => ({...s, error: e.message}));
            }
        };
        run();
    };

    const applyAnalyzedProfile = async () => {
        if (!profileState.profile || !profileState.analysisCursor) return;
        setProfileSaving(true);
        try {
            await updateUserProfile({
                profile: profileState.profile,
                analysis_cursor: profileState.analysisCursor,
                max_length: profileMaxLengthLimit,
            });
            setExistingProfile(profileState.profile);
            setProfileMode('view');
            toast.success(t('profile.analysisApplied'));
        } catch {
            toast.error(t('profile.analysisApplyFailed'));
        } finally {
            setProfileSaving(false);
        }
    };

    const profilePercent = profileState.total > 0 ? Math.round((profileState.current / profileState.total) * 100) : 0;

    const PROFILE_MAX_LENGTH_OPTIONS = [100, 200, 300, 400, 500, 1000].map(value => ({
        value: String(value),
        label: value === 200
            ? `${value} (${t('profile.default')})`
            : value === 1000 ? `${value} (${t('profile.detailed')})` : String(value),
    }));
    const PROFILE_RESPONSE_STYLE_OPTIONS = [
        {value: 'default', label: t('profile.responseStyleDefault'), description: t('profile.responseStyleDefaultDescription')},
        {value: 'professional', label: t('profile.responseStyleProfessional'), description: t('profile.responseStyleProfessionalDescription')},
        {value: 'friendly', label: t('profile.responseStyleFriendly'), description: t('profile.responseStyleFriendlyDescription')},
        {value: 'candid', label: t('profile.responseStyleCandid'), description: t('profile.responseStyleCandidDescription')},
        {value: 'quirky', label: t('profile.responseStyleQuirky'), description: t('profile.responseStyleQuirkyDescription')},
        {value: 'efficient', label: t('profile.responseStyleEfficient'), description: t('profile.responseStyleEfficientDescription')},
        {value: 'cynical', label: t('profile.responseStyleCynical'), description: t('profile.responseStyleCynicalDescription')},
        {value: 'royal_court', label: t('profile.responseStyleRoyalCourt'), description: t('profile.responseStyleRoyalCourtDescription')},
    ];

    const LANGUAGE_OPTIONS = SUPPORTED_LANGUAGES.map(l => ({value: l.value, label: l.label}));

    if (!isOpen) return null;

    return (
        <ModalOverlay className="settings-overlay">
            <div
                className={`settings-modal${tab === 'promptProcessing' ? ' settings-modal--prompt-processing' : ''}${isBackupExporting ? ' settings-modal--backup-exporting' : ''}`}
                onClick={e => e.stopPropagation()}
                onDoubleClick={handlePluginTabUnlock}
            >

                <div className="settings-header">
                    <h3>{t('title')}</h3>
                    <button className="settings-close-btn" onClick={handleClose}>×</button>
                </div>

                {isBackupExporting && (
                    <div className="backup-progress-overlay" role="status" aria-live="polite" aria-busy="true">
                        <div className="backup-progress-card">
                            <span className="backup-progress-spinner" aria-hidden="true"/>
                            <strong>{exportingDrive ? t('backup.exportingDrive', {service: backupServiceName}) : t('backup.exporting')}</strong>
                            <p>{exportingDrive ? t('backup.exportingDriveDetail', {service: backupServiceName}) : t('backup.exportingLocalDetail')}</p>
                            <div className="backup-progress-track" aria-hidden="true"><span/></div>
                        </div>
                    </div>
                )}

                {showDriveAccountSelection && !isBackupExporting && (
                    <div className="drive-backup-account-overlay" role="presentation">
                        <section className="drive-backup-account-modal" role="dialog" aria-modal="true" aria-labelledby="drive-backup-account-title">
                            <h4 id="drive-backup-account-title">{t('backup.chooseDriveAccount')}</h4>
                            <p>{t('backup.chooseDriveAccountDescription')}</p>
                            <div className="drive-backup-account-list">
                                {driveBackupAccounts.map(account => (
                                    <label key={account.id} className={selectedDriveBackupAccountId === account.id ? 'selected' : ''}>
                                        <input type="radio" name="drive-backup-account" value={account.id}
                                               checked={selectedDriveBackupAccountId === account.id}
                                               onChange={() => setSelectedDriveBackupAccountId(account.id)}/>
                                        <span className="drive-backup-account-identity"><span className="drive-backup-account-provider" aria-label={t(account.provider === 'google' ? 'tabs.google' : 'microsoft.title')}>{account.provider === 'google' ? 'G' : 'M'}</span>
                                        <strong>{account.email || account.accountId}</strong></span>
                                    </label>
                                ))}
                            </div>
                            <div className="drive-backup-account-actions">
                                <button type="button" onClick={() => setShowDriveAccountSelection(false)}>{t('common:cancel')}</button>
                                <button type="button" className="primary" disabled={!selectedDriveBackupAccountId}
                                        onClick={() => void handleExportToDrive(selectedDriveBackupAccountId)}>{t('backup.continueBackup')}</button>
                            </div>
                        </section>
                    </div>
                )}

                <div className="settings-layout" aria-busy={isBackupExporting}>

                    <nav className="settings-sidebar">
                        {([
                            {key: 'general' as Tab, icon: '⚙️', label: t('tabs.general')},
                            {key: 'profile' as Tab, icon: '👤', label: t('tabs.profile')},
                            {key: 'memory' as Tab, icon: '🗃️', label: t('tabs.memory')},
                            {key: 'runtime' as Tab, icon: '🧠', label: t('tabs.runtime')},
                            {key: 'api' as Tab, icon: '🔑', label: t('tabs.api')},
                            {key: 'promptProcessing' as Tab, icon: <SlidersHorizontal size={16} strokeWidth={1.8} aria-hidden="true"/>, label: t('tabs.promptProcessing')},
                            {key: 'skills' as Tab, icon: '🧩', label: t('tabs.skills')},
                            ...(isPluginTabVisible
                                ? [{key: 'plugins' as Tab, icon: '🔌', label: t('tabs.plugins')}]
                                : []),
                            ...(isKoreanLanguage
                                ? [{key: 'externalData' as Tab, icon: '🌐', label: t('tabs.externalData')}]
                                : []),
                            {key: 'google' as Tab, icon: 'G', label: t('tabs.google')},
                            {key: 'microsoft' as Tab, icon: 'M', label: t('microsoft.title')},
                            {key: 'apiServer' as Tab, icon: <Server size={16} strokeWidth={1.8}/>, label: t('tabs.apiServer')},
                            {key: 'scheduledTasks' as Tab, icon: <CalendarClock size={16} aria-hidden="true"/>, label: t('scheduledTasks.title')},
                            {key: 'backup' as Tab, icon: '💾', label: t('tabs.backup')},
                        ]).map(item => (
                            <button
                                key={item.key}
                                className={`settings-sidebar-item${tab === item.key ? ' active' : ''}`}
                                onClick={() => {if (item.key !== tab) requestNavigation(() => setTab(item.key));}}
                                disabled={isBackupExporting}
                            >
                                <span className="settings-sidebar-icon">{item.icon}</span>
                                {item.label}
                            </button>
                        ))}
                    </nav>

                    <div onDoubleClick={event => {
                        if (tab === 'general' && (event.metaKey || event.ctrlKey) && event.shiftKey) {
                            event.preventDefault();
                            event.stopPropagation();
                            setIsVyvowTokenVisible(true);
                        }
                    }} className={`settings-body${tab === 'promptProcessing' ? ' settings-body--prompt-processing' : ''}${tab === 'backup' ? ' settings-body--backup' : ''}`}>

                        {tab === 'apiServer' && <ApiServerSection/>}
                        {tab === 'promptProcessing' && <PromptProcessingSection registerNavigationGuard={registerPromptNavigationGuard}/>}

                        {tab === 'backup' && (
                            <div className={`settings-general settings-backup${isBackupExporting ? ' settings-backup--exporting' : ''}`} aria-busy={isBackupExporting}>
                                <div className="settings-section-label">
                                    <span>{t('backup.title')}</span>
                                    <button className="settings-refresh-btn" onClick={loadStats}
                                            disabled={statsLoading || isBackupExporting}>{statsLoading ? t('common:loading') : `↻ ${t('common:refresh')}`}</button>
                                </div>

                                {/* 원본 문서 포함 스위치 */}
                                <div className="settings-include-files-card">
                                    <div>
                                        <div className="settings-toggle-title">{t('backup.includeFiles')}</div>
                                        <div className="settings-toggle-desc">
                                            {includeFiles ? t('backup.includeFilesDescOn') : t('backup.includeFilesDescOff')}
                                        </div>
                                    </div>
                                    <div
                                        className="settings-switch-track"
                                                onClick={() => !isBackupExporting && setIncludeFiles(v => !v)}
                                        style={{background: includeFiles ? 'var(--accent)' : 'var(--border)'}}
                                    >
                                        <div className="settings-switch-knob"
                                             style={{left: includeFiles ? '21px' : '3px'}}/>
                                    </div>
                                </div>

                                <div className={`settings-backup-select-header${stats.length === 0 ? ' is-placeholder' : ''}`}>
                                    {stats.length > 0 && (
                                        <>
                                        <span className="settings-backup-select-label">{t('backup.selectIndices', {
                                            selected: selectedIndices.length,
                                            total: stats.length
                                        })}</span>
                                        <button className="settings-btn-select-all"
                                                onClick={toggleAll} disabled={isBackupExporting}>{allSelected ? t('common:deselectAll') : t('common:selectAll')}</button>
                                        </>
                                    )}
                                </div>

                                <div className="settings-index-box settings-backup-index-box">
                                    <div className="settings-index-list">
                                        {statsLoading && stats.length === 0 ?
                                            <div className="settings-index-empty">{t('common:loading')}</div>
                                            : stats.length === 0 ?
                                                <div className="settings-index-empty">{t('backup.noIndex')}</div>
                                                : stats.map(s => (
                                                    <div key={s.index}
                                                         className={`settings-index-item ${s.selected ? 'checked' : ''}`}
                                                         onClick={() => !isBackupExporting && toggleIndex(s.index)}>
                                                        <input type="checkbox" checked={s.selected}
                                                               disabled={isBackupExporting}
                                                               onChange={() => toggleIndex(s.index)}
                                                               onClick={e => e.stopPropagation()}/>
                                                        <Tooltip interactive={false} content={getBackupIndexHelp(s.index)} multiline>
                                                            <span className="settings-tooltip" tabIndex={0}
                                                                  onClick={e => e.stopPropagation()}>?</span>
                                                        </Tooltip>
                                                        <div className="settings-index-info">
                                                            <span className="settings-index-name">{s.index}</span>
                                                            <span className={`settings-index-count${s.doc_count === 0 ? ' is-empty' : ''}`}>
                                                                {t('backup.documentCount', {count: s.doc_count.toLocaleString(i18n.resolvedLanguage || i18n.language)})}
                                                            </span>
                                                        </div>
                                                    </div>
                                                ))}
                                    </div>
                                </div>

                                {driveExportResult && (
                                    <div className="settings-drive-feedback settings-drive-feedback--success" role="status">
                                        <span className="settings-drive-feedback-icon" aria-hidden="true">✓</span>
                                        <span className="settings-drive-feedback-message">
                                            {t('backup.exportDriveSuccess', {name: driveExportResult.fileName, service: driveExportResult.service})}
                                        </span>
                                        {driveExportResult.folderId && (
                                            <button
                                                type="button"
                                                className="settings-drive-feedback-link"
                                                onClick={() => {
                                                    window.dispatchEvent(new CustomEvent(OPEN_GOOGLE_DRIVE_EVENT, {
                                                        detail: {
                                                            provider: driveExportResult.provider,
                                                            folderId: driveExportResult.folderId,
                                                            folderName: 'vyact',
                                                            accountId: driveExportResult.accountId,
                                                            requestId: Date.now(),
                                                        },
                                                    }));
                                                    onClose();
                                                }}
                                            >
                                                {t('backup.openInDrive', {service: driveExportResult.service})}
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            className="settings-drive-feedback-close"
                                            aria-label={t('common:close')}
                                            onClick={() => setDriveExportResult(null)}
                                        >×</button>
                                    </div>
                                )}

                                <div className="settings-btn-row">
                                    {googleDriveAvailable ? (
                                        <>
                                            <button className="settings-btn-export" onClick={handleExport}
                                                    disabled={isBackupExporting || statsLoading || !selectedIndices.length}>
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                                                     stroke="currentColor" strokeWidth="2">
                                                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                                    <polyline points="7 10 12 15 17 10"/>
                                                    <line x1="12" y1="15" x2="12" y2="3"/>
                                                </svg>
                                                {exporting ? t('backup.exporting') : t('backup.exportLocal')}
                                            </button>
                                            <button className="settings-btn-export settings-btn-export--drive" onClick={() => void handleExportToDrive()}
                                                    disabled={isBackupExporting || statsLoading || !selectedIndices.length}>
                                                <Cloud size={16} aria-hidden="true"/>
                                                {exportingDrive ? t('backup.exportingDrive', {service: backupServiceName}) : t('backup.exportDrive')}
                                            </button>
                                        </>
                                    ) : (
                                        <button className="settings-btn-export" onClick={handleExport}
                                                disabled={isBackupExporting || statsLoading || !selectedIndices.length}>
                                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                                                 stroke="currentColor" strokeWidth="2">
                                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                                <polyline points="7 10 12 15 17 10"/>
                                                <line x1="12" y1="15" x2="12" y2="3"/>
                                            </svg>
                                            {exporting ? t('backup.exporting') : t('backup.export', {count: selectedIndices.length})}
                                        </button>
                                    )}
                                    <button className="settings-btn-import"
                                            onClick={() => fileInputRef.current?.click()}
                                            disabled={isBackupExporting || importing || previewLoading}>
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none"
                                             stroke="currentColor"
                                             strokeWidth="2">
                                            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                                            <polyline points="17 8 12 3 7 8"/>
                                            <line x1="12" y1="3" x2="12" y2="15"/>
                                        </svg>
                                        {importing ? t('backup.importing') : previewLoading ? t('common:loading') : t('backup.import')}
                                    </button>
                                </div>
                                <input ref={fileInputRef} type="file" accept=".json,.zip" onChange={handleFileSelection}
                                       className="settings-file-input-hidden"/>

                                {restoreError && <div className="settings-result-error">❌ {restoreError}</div>}
                                {restoreResult && (
                                    <div className="settings-result-success">
                                        <div className="settings-result-success-header">{t('backup.restoreComplete')}</div>
                                        {restoreResult.map(r => (
                                            <div key={r.index} className="settings-result-row">
                                                <span className="settings-result-index">{r.index}</span>
                                                <span
                                                    className="settings-result-counts">{t('backup.newCount', {count: r.inserted})} · {t('backup.skipCount', {count: r.skipped})}{r.error &&
                                                    <span className="settings-result-warn"> ⚠️</span>}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}

                        {tab === 'general' && (
                            <div className="settings-general">

                                {/* ── 언어 설정 ── */}
                                <div className="settings-general-section">
                                    <div className="settings-toggle-row settings-language-row">
                                        <div className="settings-toggle-title">{t('general.language')}</div>
                                        <div style={{width: '180px'}}>
                                            <CustomSelect
                                                options={LANGUAGE_OPTIONS}
                                                value={i18n.language}
                                                onChange={(lang) => changeLanguage(lang)}
                                                triggerStyle={{
                                                    fontSize: '13px',
                                                    padding: '5px 10px',
                                                    width: '100%' // 이제 부모(160px)를 꽉 채우도록 설정
                                                }}
                                            />
                                        </div>

                                    </div>
                                </div>

                                {/* ── 테마 설정 ── */}
                                <div className="settings-general-section">
                                    <div className="settings-toggle-row settings-language-row">
                                        <div className="settings-toggle-title">{t('general.theme')}</div>
                                        <div className="settings-select-field">
                                            <CustomSelect
                                                options={[
                                                    {value: 'dark', label: t('general.themeDark')},
                                                    {value: 'light', label: t('general.themeLight')},
                                                ]}
                                                value={theme}
                                                onChange={(value) => {
                                                    const nextTheme = value as AppTheme;
                                                    setTheme(nextTheme);
                                                    changeTheme(nextTheme);
                                                }}
                                                triggerStyle={{fontSize: '13px', padding: '5px 10px', width: '100%'}}
                                            />
                                        </div>
                                    </div>
                                </div>

                                <div className="settings-general-section">
                                    <div className="settings-toggle-row settings-language-row">
                                        <div>
                                            <div className="settings-toggle-title">{t('profile.responseStyle')}</div>
                                        </div>
                                        <div className="settings-select-field">
                                            <CustomSelect
                                                options={PROFILE_RESPONSE_STYLE_OPTIONS}
                                                value={profileResponseStyle}
                                                disabled={profileStyleSaving}
                                                onChange={value => void handleProfileResponseStyleChange(value)}
                                                dropdownClassName="settings-profile-style-dropdown"
                                                portal
                                                triggerStyle={{fontSize: '13px', padding: '5px 10px', width: '100%'}}
                                            />
                                        </div>
                                    </div>
                                </div>

                                {/* ── 부팅 시 자동 시작 ── */}
                                {isElectron && (
                                    <div className="settings-general-section">
                                        <label className="settings-toggle-row settings-toggle-row--clickable">
                                            <span className="settings-toggle-copy">
                                                <span className="settings-toggle-title">{t('general.autoStart')}</span>
                                                <span className="settings-toggle-desc">{t('general.autoStartDesc')}</span>
                                            </span>
                                            <span className="settings-switch">
                                                <input id={`${toggleIdPrefix}-autoStart`} type="checkbox" checked={autoStart}
                                                       onChange={async e => {
                                                           const v = e.target.checked;
                                                           setAutoStart(v);
                                                           try {
                                                               await window.ragAPI?.setLoginItem?.(v);
                                                           } catch {
                                                               setAutoStart(!v);
                                                           }  // 실패 시 롤백
                                                       }}/>
                                                <span className="settings-switch-slider"/>
                                            </span>
                                        </label>
                                    </div>
                                )}

                                {/* ── LLM 로그 ── */}
                                <div className="settings-general-section">
                                    <label className="settings-toggle-row settings-toggle-row--clickable">
                                        <span className="settings-toggle-copy">
                                            <span className="settings-toggle-title">{t('general.llmLog')}</span>
                                            <span className="settings-toggle-desc">{t('general.llmLogDesc')}</span>
                                        </span>
                                        <span className="settings-switch">
                                            <input id={`${toggleIdPrefix}-llmLog`} type="checkbox" checked={llmLogging}
                                                   onChange={async e => {
                                                       const v = e.target.checked;
                                                       setLlmLogging(v);
                                                       try {
                                                           await api.setLlmLogging(v);
                                                       } catch {
                                                           setLlmLogging(!v);
                                                       }  // 실패 시 롤백
                                                   }}/>
                                            <span className="settings-switch-slider"/>
                                        </span>
                                    </label>
                                </div>

                                {/* ── Tool 로그 ── */}
                                <div className="settings-general-section">
                                    <label className="settings-toggle-row settings-toggle-row--clickable">
                                        <span className="settings-toggle-copy">
                                            <span className="settings-toggle-title">{t('general.toolLog')}</span>
                                            <span className="settings-toggle-desc">{t('general.toolLogDesc')}</span>
                                        </span>
                                        <span className="settings-switch">
                                            <input id={`${toggleIdPrefix}-toolLog`} type="checkbox" checked={toolLogging}
                                                   onChange={async e => {
                                                       const v = e.target.checked;
                                                       setToolLogging(v);
                                                       try {
                                                           await api.setToolLogging(v);
                                                       } catch {
                                                           setToolLogging(!v);
                                                       }
                                                   }}/>
                                            <span className="settings-switch-slider"/>
                                        </span>
                                    </label>
                                </div>

                                {/* ── Debug 모드 ── */}
                                <div className="settings-general-section">
                                    <label className="settings-toggle-row settings-toggle-row--clickable">
                                        <span className="settings-toggle-copy">
                                            <span className="settings-toggle-title">{t('general.debugLog')}</span>
                                            <span className="settings-toggle-desc">{t('general.debugLogDesc')}</span>
                                        </span>
                                        <span className="settings-switch">
                                            <input id={`${toggleIdPrefix}-debugLog`} type="checkbox" checked={debugLogging}
                                                   disabled={debugLoggingRestarting}
                                                   onChange={async e => {
                                                       const v = e.target.checked;
                                                       setDebugLogging(v);
                                                       let restartToastId = '';
                                                       let isVyact = false;
                                                       try {
                                                           const providers = await api.getProviders();
                                                           isVyact = providers.current_type === 'vyact';
                                                           if (isVyact) {
                                                               setDebugLoggingRestarting(true);
                                                               restartToastId = toast.info(t('general.vyactRestarting'), undefined, 0);
                                                           }
                                                           const result = await api.setDebugLogging(v);
                                                           if (restartToastId) toast.dismiss(restartToastId);
                                                           if (result.runtime_restarted) toast.success(t('general.vyactRestarted'));
                                                       } catch {
                                                           if (restartToastId) toast.dismiss(restartToastId);
                                                           setDebugLogging(!v);
                                                           if (isVyact) toast.error(t('general.vyactRestartFailed'));
                                                       } finally {
                                                           setDebugLoggingRestarting(false);
                                                       }
                                                   }}/>
                                            <span className="settings-switch-slider"/>
                                        </span>
                                    </label>
                                </div>

                                {/* 모델 설정은 별도 탭에서 관리 */}

                                {/* MCP 서버 관리는 '연동 설정' 탭으로 이동됨 */}


                                {/* ── TTS 음성 설정 ── */}
                                <div className="settings-general-section">
                                    <div className="settings-mcp-provider">
                                        <div className="settings-mcp-provider-header">
                                            <span className="settings-mcp-provider-name">{t('general.ttsTitle')}</span>
                                            {kokoroAvailable !== null && (
                                                <span className="settings-mcp-coming">
                                                {kokoroAvailable ? t('general.kokoroActive') : t('general.webSpeechMode')}
                                            </span>
                                            )}
                                        </div>
                                        <div className="settings-tts-body">

                                            {kokoroAvailable ? (
                                                <>
                                                    <div className="settings-tts-selectors">
                                                        <div className="settings-tts-language-field">
                                                            <label className="settings-tts-label settings-tts-label--block">
                                                                {t('general.language')}
                                                            </label>
                                                            <CustomSelect
                                                                portal
                                                                ariaLabel={t('general.language')}
                                                                options={ttsLanguageOptions}
                                                                value={ttsLanguage}
                                                                onChange={language => {
                                                                    if (previewPlayingRef.current) void handleTtsPreview();
                                                                    setTtsLanguage(language);
                                                                }}
                                                            />
                                                        </div>
                                                        <div className="settings-tts-voice-field">
                                                            <label className="settings-tts-label settings-tts-label--block">
                                                                {t('general.kokoroVoice')}
                                                            </label>
                                                            <CustomSelect
                                                                portal
                                                                searchable
                                                                ariaLabel={t('general.kokoroVoice')}
                                                                options={KOKORO_VOICES
                                                                    .filter(voice => getKokoroVoiceLanguage(voice.value).split('-')[0] === ttsLanguage)
                                                                    .map(({value, name, lang}) => ({
                                                                        value,
                                                                        label: `${lang} ${name} — ${t(`general.voiceDesc.${KOKORO_PREFIX_DESC[value.slice(0, 2)]}`)}`,
                                                                    }))}
                                                                renderOption={(option, selected) => (
                                                                    <>
                                                                        <span className="custom-select-item-copy">{option.label}</span>
                                                                        {selected && <span className="custom-select-check">✓</span>}
                                                                        <button
                                                                            type="button"
                                                                            className={`settings-tts-option-preview${ttsPreviewPlaying && previewVoice === option.value ? ' is-playing' : ''}`}
                                                                            aria-label={`${t(ttsPreviewPlaying && previewVoice === option.value ? 'general.stop' : 'general.preview')}: ${option.label}`}
                                                                            onClick={event => {
                                                                                event.stopPropagation();
                                                                                void handleTtsPreview(option.value);
                                                                            }}
                                                                        >
                                                                            {ttsPreviewPlaying && previewVoice === option.value
                                                                                ? <Square size={12} fill="currentColor" strokeWidth={0} aria-hidden="true"/>
                                                                                : <Volume2 size={15} aria-hidden="true"/>}
                                                                        </button>
                                                                    </>
                                                                )}
                                                                value={resolveConfiguredKokoroVoice(ttsDraft, ttsLanguage) || KOKORO_LANGUAGE_DEFAULTS[ttsLanguage]}
                                                                onChange={value => {
                                                                    if (previewPlayingRef.current) void handleTtsPreview();
                                                                    applyTts({...ttsDraft, kokoroVoices: {...ttsDraft.kokoroVoices, [ttsLanguage]: value}});
                                                                }}
                                                            />
                                                        </div>
                                                    </div>
                                                </>
                                            ) : (
                                                <>
                                                    {/* Web Speech 폴백 — 기존 영어 음성 선택 */}
                                                    <label className="settings-tts-label settings-tts-label--block">
                                                        {t('general.enVoice')}
                                                    </label>
                                                    <div className="settings-tts-custom-select">
                                                        <div className="settings-tts-custom-options">
                                                            {VOICE_LIST.map(({name, descKey}) => {
                                                                const voiceLabel = `${name} — ${t(`general.voiceDesc.${descKey}`)}`;
                                                                const voice = availableVoices.find(v => v.name === name);
                                                                const installed = installedVoiceNames.has(name);
                                                                const selectedVoice = availableVoices.find(v => v.voiceURI === ttsDraft.enVoiceURI);
                                                                const isSelected = selectedVoice?.name === name;
                                                                return (
                                                                    <div
                                                                        key={name}
                                                                        className={`settings-tts-custom-option${isSelected ? ' selected' : ''}${!installed ? ' not-installed' : ''}`}
                                                                        onClick={() => {
                                                                            if (previewPlayingRef.current) {
                                                                                window.speechSynthesis.cancel();
                                                                                previewPlayingRef.current = false;
                                                                                setTtsPreviewPlaying(false);
                                                                            }
                                                                            if (!installed) {
                                                                                setVoiceInstallHint(true);
                                                                                return;
                                                                            }
                                                                            setVoiceInstallHint(false);
                                                                            applyTts({
                                                                                ...ttsDraft,
                                                                                enVoiceURI: voice!.voiceURI
                                                                            });
                                                                        }}
                                                                    >
                                                                        <span>{installed ? voiceLabel : `${voiceLabel} (${t('general.notInstalled')})`}</span>
                                                                        {isSelected && <span
                                                                            className="settings-tts-check">✓</span>}
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>

                                                    {voiceInstallHint && (
                                                        <div className="settings-tts-install-hint">
                                                            <span>{t('general.voiceNotInstalled')}</span>
                                                            <span>{t('general.voiceInstallGuide')}</span>
                                                            <div className="settings-tts-install-hint-btns">
                                                                <a href="x-apple.systempreferences:com.apple.Accessibility-Settings.extension?SpeechSettings"
                                                                   className="settings-tts-install-link-btn">⚙ {t('general.openSettings')}</a>
                                                                <button
                                                                    onClick={() => setVoiceInstallHint(false)}>{t('common:close')}</button>
                                                            </div>
                                                        </div>
                                                    )}
                                                    <p className="settings-hint settings-hint--spaced">
                                                        {t('general.enVoiceHint')}
                                                    </p>
                                                </>
                                            )}

                                            {/* 속도 + 볼륨 한 줄 50%씩 */}
                                            <div className="settings-tts-sliders-row">
                                                <div className="settings-tts-slider-half">
                                                    <div className="settings-tts-slider-header">
                                                        <span
                                                            className="settings-tts-slider-name">{t('general.speed')}</span>
                                                        <span
                                                            className="settings-tts-value">{formatLocalizedNumber(ttsDraft.rate, Number.isInteger(ttsDraft.rate * 10) ? 1 : 2)}x</span>
                                                    </div>
                                                    <div className="settings-tts-slider-wrap">
                                                        <span className="settings-tts-tick">{formatLocalizedNumber(TTS_RATE_OPTIONS[0], 1)}</span>
                                                        <input type="range" min="0" max={TTS_RATE_OPTIONS.length - 1} step="1"
                                                               value={Math.max(0, TTS_RATE_OPTIONS.indexOf(ttsDraft.rate))}
                                                               onChange={e => applyTts({...ttsDraft, rate: TTS_RATE_OPTIONS[Number(e.target.value)]})}
                                                               aria-label={t('general.speed')}
                                                               aria-valuetext={t('main:voiceChat.speedMultiplier', {rate: ttsDraft.rate})}
                                                               className="settings-tts-slider"/>
                                                        <span className="settings-tts-tick">{formatLocalizedNumber(TTS_RATE_OPTIONS[TTS_RATE_OPTIONS.length - 1], 1)}</span>
                                                    </div>

                                                </div>
                                                <div className="settings-tts-slider-half">
                                                    <div className="settings-tts-slider-header">
                                                        <span
                                                            className="settings-tts-slider-name">{t('general.volume')}</span>
                                                        <span
                                                            className="settings-tts-value">{Math.round(ttsDraft.volume * 100)}%</span>
                                                    </div>
                                                    <div className="settings-tts-slider-wrap">
                                                        <span className="settings-tts-tick">0%</span>
                                                        <input type="range" min="0" max="1" step="0.05"
                                                               value={ttsDraft.volume}
                                                               onChange={e => setTtsDraft(prev => ({
                                                                   ...prev,
                                                                   volume: parseFloat(e.target.value)
                                                               }))}
                                                               onMouseUp={commitTts}
                                                               onTouchEnd={commitTts}
                                                               className="settings-tts-slider"/>
                                                        <span className="settings-tts-tick">100%</span>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* 미리보기 */}
                                            {!kokoroAvailable && <button className="settings-tts-preview-btn" onClick={() => void handleTtsPreview()}>
                                                {ttsPreviewPlaying ? (
                                                    <>
                                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none"
                                                             stroke="currentColor" strokeWidth="2">
                                                            <rect x="6" y="4" width="4" height="16"/>
                                                            <rect x="14" y="4" width="4" height="16"/>
                                                        </svg>
                                                        {t('general.stop')}
                                                    </>
                                                ) : (
                                                    <>
                                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none"
                                                             stroke="currentColor" strokeWidth="2">
                                                            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
                                                            <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
                                                        </svg>
                                                        {t('general.preview')}
                                                    </>
                                                )}
                                            </button>}
                                        </div>
                                    </div>
                                </div>
                                {(isVyvowTokenVisible || hasVyvowToken) && <VyvowTokenSection/>}
                            </div>
                        )}

                        {tab === 'runtime' && (
                            <div className="settings-general settings-runtime-settings">
                                <div className="settings-runtime-heading">
                                    <div>
                                        <div className="settings-toggle-title">{t('runtime.title')}</div>
                                        <div className="settings-toggle-desc">{t('runtime.description')}</div>
                                    </div>
                                    <div className="settings-runtime-actions">
                                        <span className={`settings-runtime-saved${runtimeSaved ? ' is-visible' : ''}`} aria-label={runtimeSaved ? t('runtime.saving') : undefined}>
                                            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                                        </span>
                                        <button className="settings-runtime-reset" type="button" onClick={restoreDefaultRuntimeSettings} disabled={runtimeSaving}>
                                            {t('general.restoreDefaults')}
                                        </button>
                                    </div>
                                </div>
                                {RUNTIME_SETTING_SECTIONS.map(section => (
                                    <div className="settings-runtime-group" key={section.key}>
                                        <div className="settings-runtime-group-title">{t(`runtime.sections.${section.key}`)}</div>
                                        {section.fields.map(key => {
                                            return <label className="settings-runtime-row" key={key}>
                                                <span className="settings-runtime-label">
                                                    <Tooltip interactive={false} content={t(`runtime.fields.${key}.help`)} multiline size="medium">
                                                        <span className="settings-tooltip" tabIndex={0} aria-label={t('runtime.help')}>?</span>
                                                    </Tooltip>
                                                    {t(`runtime.fields.${key}.label`)}
                                                </span>
                                                <span className="settings-runtime-input-wrap">
                                                    <span className={`settings-runtime-saved settings-runtime-field-saved${runtimeSavedField === key ? ' is-visible' : ''}`} aria-label={runtimeSavedField === key ? t('runtime.saving') : undefined}>
                                                        <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m3 8 3 3 7-7" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>
                                                    </span>
                                                    <input className="settings-runtime-input" type="text" inputMode="decimal" value={runtimeInputValues[key] ?? ''}
                                                       placeholder={DEFAULT_RUNTIME_SETTINGS[key] === null ? '-' : ''}
                                                       onChange={e => {
                                                           const rawValue = e.currentTarget.value;
                                                           if (rawValue !== '' && !/^-?\d*\.?\d*$/.test(rawValue)) return;
                                                           setRuntimeInputValues(current => ({...current, [key]: rawValue}));
                                                           const value = Number(rawValue);
                                                           if (rawValue !== '' && Number.isFinite(value)) {
                                                               setRuntimeSettings(current => ({...current, [key]: value}));
                                                           }
                                                       }}
                                                       onBlur={async e => {
                                                           const raw = e.currentTarget.value.trim();
                                                           if (raw === '') {
                                                               const nextSettings = {...runtimeSettings, [key]: null};
                                                               setRuntimeSettings(nextSettings);
                                                               setRuntimeInputValues(current => ({...current, [key]: ''}));
                                                               await saveRuntimeSettings(nextSettings, key);
                                                               return;
                                                           }
                                                           const value = Number(raw);
                                                           if (!Number.isFinite(value)) {
                                                               setRuntimeInputValues(current => ({...current, [key]: runtimeSettings[key] === null ? '' : String(runtimeSettings[key])}));
                                                               return;
                                                           }
                                                           const normalized = normalizeRuntimeSetting(key, value);
                                                           const nextSettings = {...runtimeSettings, [key]: normalized};
                                                           setRuntimeSettings(nextSettings);
                                                           await saveRuntimeSettings(nextSettings, key);
                                                       }}
                                                       onKeyDown={async e => {
                                                           if (e.key !== 'Enter') return;
                                                           e.preventDefault();
                                                           const value = Number(runtimeInputValues[key]);
                                                           if (!Number.isFinite(value)) return;
                                                           const normalized = normalizeRuntimeSetting(key, value);
                                                           const nextSettings = {...runtimeSettings, [key]: normalized};
                                                           setRuntimeSettings(nextSettings);
                                                           await saveRuntimeSettings(nextSettings, key);
                                                       }}/>
                                                </span>
                                            </label>
                                        })}
                                    </div>
                                ))}
                            </div>
                        )}

                        {tab === 'microsoft' && <div className="settings-general"><div className="settings-general-section"><MicrosoftWorkspaceSection/></div></div>}
                        {tab === 'google' && (
                            <div className="settings-general">
                                <div className="settings-general-section">
                                    <McpServersSection scope="google"/>
                                </div>
                            </div>
                        )}

                        {tab === 'api' && (
                            <div className="settings-general settings-general--ai-tools">

                                {/* ── MCP 서버 (신규 통합 관리) ── */}
                                <div className="settings-general-section">
                                    <McpServersSection initialServerId={initialMcpServerId}/>
                                </div>
                            </div>
                        )}

                        {isKoreanLanguage && tab === 'externalData' && (
                            <div className="settings-general">
                                <ExternalDataSection/>
                            </div>
                        )}

                        {tab === 'scheduledTasks' && (
                            <div className="settings-general"><ScheduledTasksSection/></div>
                        )}

                        {tab === 'skills' && (
                            <div className="settings-general"
                                 style={{flex: 1, display: 'flex', flexDirection: 'column'}}>
                                <SkillsSection/>
                            </div>
                        )}

                        {tab === 'plugins' && (
                            <div className="settings-general">
                                <PluginsSection/>
                            </div>
                        )}

                        {tab === 'memory' && (
                            <div className="settings-general settings-general--memory">
                                <UserMemorySection/>
                            </div>
                        )}

                        {tab === 'profile' && (
                            <div className="settings-general">
                                <div className="settings-profile-name-row">
                                    <label className="settings-profile-name-label" htmlFor={`${toggleIdPrefix}-nickname`}>
                                        {t('profile.nickname')}
                                    </label>
                                    {nicknameEditing ? (
                                        <form className="settings-profile-name-editor" onSubmit={saveNickname}>
                                            <input
                                                id={`${toggleIdPrefix}-nickname`}
                                                className="settings-profile-name-input"
                                                value={nicknameEdit}
                                                onChange={event => setNicknameEdit(event.target.value)}
                                                placeholder={t('profile.nicknamePlaceholder')}
                                                disabled={nicknameSaving}
                                                autoFocus
                                                onKeyDown={event => {
                                                    if (event.key === 'Escape') {
                                                        event.stopPropagation();
                                                        if (!nicknameSaving) setNicknameEditing(false);
                                                    }
                                                }}
                                            />
                                            <button type="button" className="remember-cancel-btn"
                                                    disabled={nicknameSaving} onClick={() => setNicknameEditing(false)}>
                                                {t('common:cancel')}
                                            </button>
                                            <button type="submit" className="remember-start-btn" disabled={nicknameSaving}>
                                                {t(nicknameSaving ? 'common:saving' : 'common:save')}
                                            </button>
                                        </form>
                                    ) : (
                                        <div className="settings-profile-name-display">
                                            <span>{existingNickname || t('common:notSet')}</span>
                                            <button type="button" className="settings-profile-name-edit" disabled={profileLoading}
                                                    aria-label={`${t('profile.nickname')} ${t('common:edit')}`}
                                                    onClick={() => { setNicknameEdit(existingNickname); setNicknameEditing(true); }}>
                                                <Pencil size={16} aria-hidden="true"/>
                                            </button>
                                        </div>
                                    )}
                                </div>
                                {/* 최대 글자 수 — 보기/편집 공통 */}
                                {(profileMode === 'view' || profileMode === 'edit') && (
                                    <div className="settings-general-section settings-profile-preferences-card">
                                        <div className="remember-setup-row">
                                            <span className="settings-profile-preference-copy"><span>{t('profile.maxLength')}</span><small>{t('profile.maxLengthDescription')}</small></span>
                                            <CustomSelect
                                                options={PROFILE_MAX_LENGTH_OPTIONS}
                                                value={profileMaxLength}
                                                onChange={handleProfileMaxLengthChange}
                                                className="settings-profile-length-select"
                                                triggerStyle={{fontSize: '13px', padding: '8px 10px'}}
                                            />
                                        </div>
                                    </div>
                                )}

                                {profileMode === 'view' && (
                                    <>
                                        <div className="settings-profile-summary-card">
                                            <div className={`settings-profile-content settings-profile-summary-content${!profileLoading && !existingProfile ? ' is-empty' : ''}`}>
                                                {profileLoading ? (
                                                    <div className="remember-profile-loading">{t('profile.checking')}</div>
                                                ) : existingProfile ? (
                                                    <div className="remember-profile-text">{existingProfile}</div>
                                                ) : (
                                                    <div className="settings-profile-label">{t('profile.noProfile')}</div>
                                                )}
                                            </div>
                                        </div>
                                        <div className="settings-profile-actions settings-profile-summary-actions">
                                            <button className="remember-edit-btn" onClick={profileEnterEdit}
                                                    disabled={profileLoading}>
                                                {t(existingProfile ? 'common:edit' : 'profile.writeProfile')}
                                            </button>
                                            <button className="remember-start-btn" onClick={profileStartAnalyze}>
                                                {t('profile.aiAnalyze')}
                                            </button>
                                        </div>
                                    </>
                                )}
                                {profileMode === 'edit' && (
                                    <>
                                        <div className="settings-general-section settings-profile-content">
                                            <div className="settings-profile-label">{t('profile.editProfile')}</div>
                                            <textarea
                                                className="remember-edit-textarea"
                                                value={profileEditText}
                                                maxLength={profileMaxLengthLimit}
                                                onChange={e => setProfileEditText(e.target.value.slice(0, profileMaxLengthLimit))}
                                                placeholder={t('profile.editPlaceholder')}
                                                autoFocus
                                            />
                                            <div
                                                className="remember-edit-count">{t('profile.charCount', {
                                                    count: profileEditText.length,
                                                    max: profileMaxLengthLimit,
                                                })}</div>
                                        </div>
                                        <div className="settings-profile-actions">
                                            <button className="remember-cancel-btn"
                                                    onClick={() => setProfileMode('view')}>{t('common:cancel')}</button>
                                            <button className="remember-start-btn" onClick={profileHandleSave}
                                                    disabled={profileSaving}>
                                                {profileSaving ? t('common:saving') : t('common:save')}
                                            </button>
                                        </div>
                                    </>
                                )}
                                {profileMode === 'analyze' && !profileState.done && !profileState.error && (
                                    <div className="settings-general-section">
                                        <div className="remember-progress">
                                            <div className="remember-status">{profileState.status}</div>
                                            {profileState.total > 0 && (
                                                <>
                                                    <div className="remember-bar-wrap">
                                                        <div className="remember-bar"
                                                             style={{width: `${profilePercent}%`}}/>
                                                    </div>
                                                    <div className="remember-count">
                                                        {profileState.current} / {profileState.total}
                                                        {profileState.currentTitle && <span
                                                            className="remember-cur-title"> — {profileState.currentTitle}</span>}
                                                    </div>
                                                </>
                                            )}
                                            <div className="remember-spinner"/>
                                        </div>
                                    </div>
                                )}
                                {profileMode === 'analyze' && profileState.error && (
                                    <div className="settings-general-section">
                                        <div className="remember-error">❌ {profileState.error}</div>
                                        <div className="settings-profile-actions">
                                            <button className="remember-cancel-btn"
                                                    onClick={() => setProfileMode('view')}>{t('common:back')}</button>
                                        </div>
                                    </div>
                                )}
                                {profileMode === 'analyze' && profileState.done && (
                                    <>
                                        <div className="settings-general-section">
                                            <div className="remember-done-msg">✅ {profileState.status}</div>
                                            {profileState.profile && (
                                                <div className="remember-profile-preview" style={{marginTop: '14px'}}>
                                                    <div
                                                        className="settings-profile-label">{t('profile.analyzedProfile')}</div>
                                                    <div className="remember-profile-text">{profileState.profile}</div>
                                                </div>
                                            )}
                                        </div>
                                        <div className="settings-profile-actions">
                                            <button className="remember-cancel-btn"
                                                    onClick={() => setProfileMode('view')}>{t('profile.discardAnalysis')}</button>
                                            {profileState.current > 0 && <button className="remember-start-btn"
                                                    disabled={profileSaving || !profileState.analysisCursor}
                                                    onClick={() => void applyAnalyzedProfile()}>
                                                {profileSaving ? t('common:saving') : t('profile.applyAnalysis')}
                                            </button>}
                                        </div>
                                    </>
                                )}
                            </div>
                        )}

                    </div>
                    {/* settings-body */}

                </div>
                {/* settings-layout */}
                {backupPreview && restoreFile && (
                    <div className="restore-preview-backdrop" onClick={closeRestorePreview}>
                        <section className="restore-preview-modal" role="dialog" aria-modal="true"
                                 aria-labelledby="restore-preview-title" onClick={e => e.stopPropagation()}>
                            <div className="restore-preview-header">
                                <div>
                                    <span className="restore-preview-eyebrow">{t('backup.restorePreview')}</span>
                                    <h4 id="restore-preview-title">{t('backup.previewTitle')}</h4>
                                    <p>{restoreFile.name}</p>
                                </div>
                                <button className="restore-preview-close" onClick={closeRestorePreview} disabled={importing} aria-label={t('common:close')}>×</button>
                            </div>
                            <div className="restore-preview-note">{t('backup.previewDescription')}</div>
                            <div className="restore-preview-selection-header">
                                <span>{t('backup.restoreIndices', {selected: restoreIndices.length, total: backupPreview.indices.length})}</span>
                                <button disabled={importing} onClick={() => setRestoreIndices(restoreIndices.length === backupPreview.indices.length ? [] : backupPreview.indices.map(({name}) => name))}>
                                    {restoreIndices.length === backupPreview.indices.length ? t('common:deselectAll') : t('common:selectAll')}
                                </button>
                            </div>
                            <div className="restore-preview-list">
                                {backupPreview.indices.map(({name, count}) => {
                                    const isSettings = BACKUP_SETTINGS_INDICES.has(name);
                                    return <label key={name} className={`restore-preview-item ${restoreIndices.includes(name) ? 'checked' : ''}`}>
                                        <input type="checkbox" checked={restoreIndices.includes(name)} disabled={importing} onChange={() => toggleRestoreIndex(name)}/>
                                        <Tooltip interactive={false} content={getBackupIndexHelp(name)} multiline>
                                            <span className="settings-tooltip" tabIndex={0} onClick={e => e.preventDefault()}>?</span>
                                        </Tooltip>
                                        <span className="restore-preview-item-main"><strong>{name}</strong>{isSettings && <small>{t('backup.settingsOverwrite')}</small>}</span>
                                        <span>{t('backup.documentCount', {count})}</span>
                                    </label>;
                                })}
                            </div>
                            {backupPreview.file_count > 0 && <label className="restore-preview-files">
                                <input type="checkbox" checked={restoreFiles} disabled={importing} onChange={e => setRestoreFiles(e.target.checked)}/>
                                <span><strong>{t('backup.restoreFiles')}</strong><small>{t('backup.restoreFilesDesc', {count: backupPreview.file_count})}</small></span>
                            </label>}
                            <div className="restore-preview-actions">
                                <button className="restore-preview-cancel" onClick={closeRestorePreview} disabled={importing}>{t('common:cancel')}</button>
                                <button className="restore-preview-confirm" onClick={handleRestore} disabled={importing || !restoreIndices.length}>
                                    {importing ? t('backup.importing') : t('backup.restoreSelected', {count: restoreIndices.length})}
                                </button>
                            </div>
                        </section>
                    </div>
                )}
            </div>
        </ModalOverlay>
    );
};

export default SettingsModal;
