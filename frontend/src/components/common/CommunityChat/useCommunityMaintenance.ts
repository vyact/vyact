import {useCallback, useEffect, useRef, useState} from 'react';

const RECOVERY_INTERVAL_MS = 30_000;
const FAILURE_RECHECK_INTERVAL_MS = 5_000;

export function useCommunityMaintenance(visible: boolean) {
    const [maintenance, setMaintenance] = useState<string | null>(null);
    const currentRequest = useRef<AbortController | null>(null);
    const lastCheck = useRef(-Infinity);

    const check = useCallback(() => {
        if (!visible || document.hidden || currentRequest.current
            || performance.now() - lastCheck.current < FAILURE_RECHECK_INTERVAL_MS) return;
        const controller = new AbortController();
        currentRequest.current = controller;
        lastCheck.current = performance.now();
        void fetch('/api/community/maintenance', {signal: controller.signal, cache: 'no-store'})
            .then(response => response.ok ? response.json() : null)
            .then(result => {
                if (controller.signal.aborted) return;
                if (result?.active === false) setMaintenance(null);
                if (result?.active === true && typeof result.html === 'string') setMaintenance(result.html);
            })
            .catch(() => {})
            .finally(() => {
                if (currentRequest.current === controller) currentRequest.current = null;
            });
    }, [visible]);

    useEffect(() => () => {
        currentRequest.current?.abort();
        currentRequest.current = null;
        lastCheck.current = -Infinity;
    }, [visible]);

    useEffect(() => {
        if (!visible || !maintenance) return;
        const timer = window.setInterval(check, RECOVERY_INTERVAL_MS);
        document.addEventListener('visibilitychange', check);
        return () => {
            window.clearInterval(timer);
            document.removeEventListener('visibilitychange', check);
        };
    }, [check, maintenance, visible]);

    return {maintenance, check};
}
