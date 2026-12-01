import {useEffect, useState} from 'react';

const CHECK_INTERVAL_MS = 30_000;

export function useCommunityMaintenance(visible: boolean) {
    const [maintenance, setMaintenance] = useState<string | null>();

    useEffect(() => {
        if (!visible) return;
        const session = new AbortController();
        let checking = false;

        async function check() {
            if (document.hidden || checking) return;
            checking = true;
            try {
                const response = await fetch('/api/community/maintenance', {signal: session.signal, cache: 'no-store'});
                if (!response.ok) throw new Error();
                const result = await response.json();
                if (session.signal.aborted) return;
                if (result.active === false) {
                    setMaintenance(null);
                } else if (result.active === true && typeof result.url === 'string') {
                    setMaintenance(result.url);
                } else {
                    throw new Error();
                }
            } catch {
                // On the first check, allow chat if the CDN is unavailable. Later failures preserve the last screen.
                if (!session.signal.aborted) setMaintenance(previous => previous ?? null);
            } finally {
                checking = false;
            }
        }

        void check();
        const timer = window.setInterval(check, CHECK_INTERVAL_MS);
        document.addEventListener('visibilitychange', check);
        return () => {
            session.abort();
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', check);
        };
    }, [visible]);

    return maintenance;
}
