import {useEffect, useState} from 'react';

type ServiceAnnouncement = {
    id: string;
    title: string;
    body: string;
    startsAt: string;
    endsAt: string;
};

type ReceivedAnnouncement = ServiceAnnouncement & {receivedAt: number};

const ANNOUNCEMENT_HISTORY_KEY = 'vyact:service-announcement-history';
const REFRESH_INTERVAL_MS = 5 * 60 * 1000;
const HIDDEN_ANNOUNCEMENTS_KEY = 'vyact:hidden-service-announcements';

function readHiddenIds(): Set<string> {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(HIDDEN_ANNOUNCEMENTS_KEY) ?? '[]');
        return new Set(Array.isArray(value) ? value.filter(id => typeof id === 'string') : []);
    } catch {
        return new Set();
    }
}

function readAnnouncementHistory(): ReceivedAnnouncement[] {
    try {
        const value: unknown = JSON.parse(localStorage.getItem(ANNOUNCEMENT_HISTORY_KEY) ?? '[]');
        if (!Array.isArray(value)) return [];
        return value.filter((item): item is ReceivedAnnouncement =>
            item && typeof item.id === 'string' && typeof item.title === 'string'
            && typeof item.body === 'string' && typeof item.startsAt === 'string'
            && typeof item.endsAt === 'string' && Number.isFinite(item.receivedAt));
    } catch {
        return [];
    }
}

function mergeAnnouncementHistory(
    history: ReceivedAnnouncement[], received: ServiceAnnouncement[], receivedAt: number,
): ReceivedAnnouncement[] {
    const byId = new Map(history.map(item => [item.id, item]));
    let changed = false;
    for (const item of received) {
        const previous = byId.get(item.id);
        if (previous && previous.title === item.title && previous.body === item.body
            && previous.startsAt === item.startsAt && previous.endsAt === item.endsAt) continue;
        byId.set(item.id, {...item, receivedAt: previous?.receivedAt ?? receivedAt});
        changed = true;
    }
    return changed ? [...byId.values()] : history;
}

export function useServiceAnnouncements() {
    const [announcements, setAnnouncements] = useState<ServiceAnnouncement[]>([]);
    const [history, setHistory] = useState(readAnnouncementHistory);
    const [now, setNow] = useState(Date.now);
    const [hiddenIds, setHiddenIds] = useState(readHiddenIds);
    const [closedIds, setClosedIds] = useState<Set<string>>(() => new Set());

    useEffect(() => {
        let request: AbortController | undefined;
        let lastAttempt = 0;

        const refresh = async () => {
            const time = Date.now();
            setNow(time);
            if (document.hidden || request || time - lastAttempt < REFRESH_INTERVAL_MS) return;
            lastAttempt = time;
            const controller = new AbortController();
            request = controller;
            try {
                const response = await fetch('/api/service-announcements', {signal: controller.signal});
                if (response.ok) {
                    const result: ServiceAnnouncement[] = await response.json();
                    if (!controller.signal.aborted && Array.isArray(result)) {
                        const receivedAt = Date.now();
                        setNow(receivedAt);
                        setAnnouncements(result);
                        setHistory(previous => mergeAnnouncementHistory(previous, result, receivedAt));
                    }
                }
            } catch {
                // Keep the last successful list and let each notice expire locally.
            } finally {
                request = undefined;
            }
        };

        void refresh();
        const interval = window.setInterval(refresh, REFRESH_INTERVAL_MS);
        document.addEventListener('visibilitychange', refresh);
        return () => {
            request?.abort();
            window.clearInterval(interval);
            document.removeEventListener('visibilitychange', refresh);
        };
    }, []);

    useEffect(() => {
        if (!history.length) return;
        try {
            localStorage.setItem(ANNOUNCEMENT_HISTORY_KEY, JSON.stringify(history));
        } catch {
            // Keep the in-memory history if browser storage is unavailable.
        }
    }, [history]);

    const active = announcements.filter(announcement => Date.parse(announcement.endsAt) > now);
    const nextExpiry = Math.min(...active.map(announcement => Date.parse(announcement.endsAt)));

    useEffect(() => {
        if (!Number.isFinite(nextExpiry)) return;
        const delay = Math.min(REFRESH_INTERVAL_MS, Math.max(0, nextExpiry - Date.now()));
        const timer = window.setTimeout(() => setNow(Date.now()), delay);
        return () => window.clearTimeout(timer);
    }, [nextExpiry, now]);

    function close(id: string, hide: boolean) {
        setClosedIds(previous => new Set(previous).add(id));
        if (hide) {
            const next = new Set([...readHiddenIds(), ...hiddenIds, id]);
            setHiddenIds(next);
            try {
                localStorage.setItem(HIDDEN_ANNOUNCEMENTS_KEY, JSON.stringify([...next]));
            } catch {
                // The in-memory dismissal still applies to this session.
            }
        }
    }

    return {
        active,
        history,
        nextPopup: active.find(announcement => !hiddenIds.has(announcement.id) && !closedIds.has(announcement.id)),
        close,
    };
}
