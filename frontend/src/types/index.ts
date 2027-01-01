// 모델 관련 타입
export interface ModelInfo {
    id?: string;
    name: string;
    desc: string;
    size?: string;
    recommended?: boolean;
}

// 메시지 관련 타입
export interface MessageAttachment {
    type: 'image' | 'zip' | 'file';
    filename?: string;
    original_name?: string;
    saved_name?: string;
    path?: string;
    url?: string;
    file_count?: number;
    files?: unknown[];
    content?: string;
}

// 뉴스 기사 첨부
export interface ArticleAttachment {
    title: string;
    url: string;
    content: string;
    source: string;
    indexed_at?: string;
    application_deadline?: string;
    file_id?: string;  // 인덱싱된 문서 참조용
    source_type?: 'document' | 'web';
}

export interface McpCatalogField {
    key: string;
    label: string;
    type: 'text' | 'secret' | 'dir_list' | 'lines' | 'env' | 'select' | 'file_json' | 'toggle';
    required?: boolean;
    options?: Array<{ value: string; label: string }>;
}

export interface McpCatalogEntry {
    label: string;
    kind: string;
    fields: McpCatalogField[];
    default_prompt?: string;
    singleton?: boolean;
}

export interface McpServer {
    id: string;
    type: string;
    enabled: boolean;
    config: Record<string, unknown>;
    prompt?: string;
}

export interface WebSearchCreditSummary {
    used: number | null;
    limit: number | null;
    remaining: number | null;
}

export type WebSearchUsage = {
    status: 'ok';
    estimated?: boolean;
    available?: boolean;
    plan: WebSearchCreditSummary;
    paygo: WebSearchCreditSummary;
    key: WebSearchCreditSummary;
} | {status: 'missing_key' | 'invalid_key' | 'rate_limited' | 'unavailable'};

export interface PluginSettingsDefinition {
    endpoint: string;
    fields: Array<{
        id: string;
        type: 'secret';
        label: string;
        description?: string;
        help_url?: string;
    }>;
}

export interface InstalledPlugin {
    id: string;
    name: string;
    version: string;
    description?: string;
    mcp_types?: string[];
    data_indices?: string[];
    removal_items?: string[];
    settings?: PluginSettingsDefinition;
}

export interface InjectedContextItem {
    source: string;
    title?: string;
    data: string;
    context_origin?: 'external_data';
    external_document?: Record<string, unknown>;
}

// 로컬 모델 응답의 토큰수/처리시간 통계 (단위: eval_count류는 토큰 개수, duration류는 나노초)
export interface MessageStats {
    provider_rate_limit_is_groq?: boolean;
    provider_remaining_tokens?: number | null;
    provider_remaining_requests?: number | null;
    groq_remaining_tokens?: number | null;
    groq_remaining_requests?: number | null;
    load_duration?: number | null;
    prompt_eval_count?: number | null;
    cached_tokens?: number | null;
    prompt_eval_duration?: number | null;
    prompt_tokens_per_second?: number | null;
    eval_count?: number | null;
    eval_duration?: number | null;
    completion_tokens_per_second?: number | null;
    total_duration?: number | null;
    llm_total_duration?: number | null;
    tool_duration?: number | null;
    tool_call_count?: number | null;
    llm_rounds?: number | null;
}

/** 실행 중인 MCP/code tool의 사용자 표시용 상태. */
export interface ToolActivity {
    id?: string;
    name?: string;
    phase: 'judging' | 'running' | 'completed';
    outcome?: 'success' | 'rejected' | 'failed';
    awaitingApproval?: boolean;
    group?: 'analysis' | 'code' | 'tool';
    label: string;
    detail?: string;
    links?: Array<{label: string; url: string}>;
    startedAt?: number;
    completedAt?: number;
}

export interface MemoryUpdate {
    id: string;
    memory_type: string;
    category: string;
    content: string;
}

export interface ResponseProgressMessage {
    id?: string;
    content: string;
    createdAt: number;
}

export interface CodeChangeFile {
    folderId: string;
    path: string;
    status: 'added' | 'modified' | 'deleted';
    additions: number;
    deletions: number;
    diff: string;
}

export interface CodeChanges {
    files: CodeChangeFile[];
    additions: number;
    deletions: number;
    undoToken?: string;
}

export interface ToolApprovalRequest {
    canRemember?: boolean;
    id: string;
    name: string;
    args: Record<string, unknown>;
}

export interface Message {
    id?: string;
    role: 'user' | 'assistant';
    content: string;
    timestamp?: string;
    model?: string;
    attachments?: MessageAttachment[];
    isError?: boolean;
    isStopped?: boolean;
    errorTitle?: string;
    errorCode?: 'tool_repeat_blocked' | 'tool_failures_exhausted' | 'tool_round_limit' | 'model_no_response' | 'tool_call_failed' | 'reasoning_token_limit' | 'context_length_exceeded';
    toolStatus?: ToolActivity;  // MCP/code tool 실행 진행표시
    pendingToolApproval?: ToolApprovalRequest;
    activityLog?: ToolActivity[]; // 도구·LLM 실행 흐름 누적 표시
    memoryUpdates?: MemoryUpdate[]; // 이 응답에서 실제로 저장하거나 갱신한 기억
    progressMessages?: ResponseProgressMessage[]; // tool 호출 전 모델이 설명한 진행 과정
    followups?: string[];  // 응답 말미 <followups> 블록에서 파싱한 후속 질문 목록
    isGeneratedImage?: boolean;
    articleSources?: ArticleAttachment[];  // 기사 기반 질의 시 참고 기사
    pdfFile?: string;
    injectedContext?: InjectedContextItem[];  // 이번 응답의 LLM 주입 데이터 (검증용)
    stats?: MessageStats;  // 토큰수/처리시간 통계 (provider가 제공할 때 assistant 메시지에 저장)
    truncated?: boolean;  // 모델 출력 한도에 도달하여 응답이 잘렸는지 여부
    codeChanges?: CodeChanges;
    pdfParams?: {
        prompt: string;
        page_count: number;
        page_count_auto?: boolean;
        language: string;
        style: string;
        output_format?: 'pdf' | 'pptx';
        aspect_ratio?: 'auto' | 'widescreen' | 'a4';
        article_urls?: string[];
        image_filenames?: string[];
    };  // PDF 생성 시 파일명
}

// 소스 관련 타입
export interface Source {
    source: string;
    url: string;
    title: string;
    score: string;
}

/** 채팅 및 스트리밍 응답의 RAG/MCP 출처 항목. */
export interface ChatSource {
    title?: string;
    content?: string;
    url?: string;
    source?: string;
    indexed_at?: string;
    application_deadline?: string;
    file_id?: string | null;
    score?: number | string;
}

// 대화 관련 타입
export interface Conversation {
    ai4all?: {model: string};
    conv_id: string;
    title: string;
    created_at?: string;
    updated_at?: string;
    project_id?: string;
    is_favorite?: boolean;
    has_summary?: boolean;
}

export interface Project { id: string; name: string; color?: string; folder_paths?: string[]; project_prompt?: string; created_at: string; updated_at: string; }
export interface ProjectMemoryItem { id: string; text: string; status: 'active' | 'completed' | 'superseded'; supersedes?: string; superseded_by?: string; owner?: string; due_date?: string; source_conv_id?: string; created_at: string; updated_at: string; }
export interface ProjectMemory { summary: string; decisions: ProjectMemoryItem[]; action_items: ProjectMemoryItem[]; updated_at: string; }
export interface KnowledgeCollectionItem { source_type: 'document' | 'memo' | 'email_thread'; source_id: string; }
export interface KnowledgeCollection { id: string; name: string; description?: string; instruction?: string; items: KnowledgeCollectionItem[]; created_at: string; updated_at: string; sort_order?: number; }

// API 응답 타입
export interface ChatResponse {
    answer: string;
    sources?: ChatSource[];
    model?: string;
    conv_id?: string;
    response_type?: 'action' | 'simple';
    assistant_message?: Message;
    conversation_title?: string;
    ai4all_model?: string;
}

export interface HistoryResponse {
    conversations: Conversation[];
    favorite_conversations?: Conversation[];
    total?: number;
}

export interface QuickNote {
    id: string;
    text: string;
    done: boolean;
    created_at: string;
    updated_at: string;
}

export interface ConversationDetailResponse {
    conv_id: string;
    title: string;
    messages: Message[];
    created_at?: string;
    updated_at?: string;
}

export interface StatusResponse {
    status: 'ok' | 'error';
    models: string[];
    active_model?: string;
    model_type?: 'chat' | 'image_gen' | 'image_edit';
    is_image_model?: boolean;
}

export interface CrawlResponse {
    status: string;
    count?: number;
    message?: string;
}

// 설치 관련 타입
export interface InstallProgress {
    stage: string;
    progress: number;
    message: string;
}

export type LogType = 'info' | 'ok' | 'log' | 'error';

export interface LogEntry {
    type: LogType;
    message: string;
}
