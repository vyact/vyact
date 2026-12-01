import {useEffect, useState} from 'react';

type ServiceAnnouncement = {
    id: string;
    title: string;
    body: string;
    startsAt: string;
    endsAt: string;
};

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

export function useServiceAnnouncements() {
    const [announcements, setAnnouncements] = useState<ServiceAnnouncement[]>([]);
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
                        setNow(Date.now());
                        setAnnouncements(result);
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
        nextPopup: active.find(announcement => !hiddenIds.has(announcement.id) && !closedIds.has(announcement.id)),
        close,
    };
}
