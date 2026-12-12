import {assertOk} from '../utils/apiError';

export interface ScheduledTaskInput {
    name: string;
    cron: string | null;
    timezone: string | null;
    enabled: boolean;
    python_code: string;
    requirements: string;
}

export interface ScheduledRun {
    id: string;
    scheduled_at: string;
    started_at: string;
    finished_at?: string;
    status: 'running' | 'succeeded' | 'failed' | 'interrupted';
}

export interface ScheduledTask extends ScheduledTaskInput {
    id: string;
    active: ScheduledRun | null;
    manual?: string;
    history: ScheduledRun[];
}

type TestEvent = {output?: string; truncated?: boolean; status?: 'succeeded' | 'failed' | 'timedOut'};

async function response(path: string, method: string, body?: unknown, signal?: AbortSignal) {
    return assertOk(await fetch(`/api/scheduled-tasks${path}`, {
        method, signal,
        headers: {'X-Vyact-Settings': 'scheduled-tasks', 'Content-Type': 'application/json'},
        body: body === undefined ? undefined : JSON.stringify(body),
    }));
}

async function request<T>(path = '', method = 'GET', body?: unknown): Promise<T> {
    return (await response(path, method, body)).json();
}

async function test(pythonCode: string, requirements: string, onEvent: (event: TestEvent) => void, signal: AbortSignal) {
    const stream = (await response('/test', 'POST', {python_code: pythonCode, requirements}, signal)).body;
    if (!stream) throw new Error('missing_test_output');
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader();
    try {
        let pending = '';
        let finished = false;
        for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            const lines = (pending + value).split('\n');
            pending = lines.pop() ?? '';
            for (const line of lines) {
                const event: TestEvent = JSON.parse(line);
                if (event.status) finished = true;
                onEvent(event);
            }
        }
        if (!finished) throw new Error('incomplete_test_output');
    } finally {
        reader.releaseLock();
    }
}

export const scheduledTasks = {
    list: () => request<ScheduledTask[]>(),
    timezones: () => request<{local: string; options: string[]}>('/timezones'),
    validate: (cron: string, timezone: string) => request<{valid: boolean}>('/validate', 'POST', {cron, timezone}),
    save: (id: string | null, input: ScheduledTaskInput) =>
        id ? request<{id: string}>(`/${encodeURIComponent(id)}`, 'PUT', input) : request<{id: string}>('', 'POST', input),
    setEnabled: (id: string, enabled: boolean) =>
        request<{id: string; enabled: boolean}>(`/${encodeURIComponent(id)}/enabled`, 'PATCH', {enabled}),
    run: (id: string) => request<{id: string; scheduled_at: string}>(`/${encodeURIComponent(id)}/run`, 'POST'),
    remove: (id: string) => request(`/${encodeURIComponent(id)}`, 'DELETE'),
    format: (pythonCode: string) => request<{python_code: string}>('/format', 'POST', {python_code: pythonCode}),
    test,
};
