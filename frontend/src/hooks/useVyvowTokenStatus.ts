import {useSyncExternalStore} from 'react';
import {api} from '../services/api';
import {VYVOW_TOKEN_CHANGED} from '../services/vyvow';

const listeners = new Set<() => void>();
let hasToken: boolean | undefined;
let pending: Promise<void> | undefined;

function publish(value: boolean) {
    if (value === hasToken) return;
    hasToken = value;
    listeners.forEach(listener => listener());
}

export function refreshVyvowTokenStatus() {
    if (pending) return pending;
    const request = api.getVyvowTokenStatus().then(status => status.has_token, () => false).then(value => {
        // A save or deletion supersedes any earlier status request.
        if (pending !== request) return;
        pending = undefined;
        publish(value);
    });
    pending = request;
    return request;
}

function handleChange(event: Event) {
    pending = undefined;
    publish((event as CustomEvent<unknown>).detail === true);
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    if (listeners.size === 1) {
        window.addEventListener(VYVOW_TOKEN_CHANGED, handleChange);
        window.addEventListener('focus', refreshVyvowTokenStatus);
        void refreshVyvowTokenStatus();
    }
    return () => {
        listeners.delete(listener);
        if (!listeners.size) {
            window.removeEventListener(VYVOW_TOKEN_CHANGED, handleChange);
            window.removeEventListener('focus', refreshVyvowTokenStatus);
            hasToken = undefined;
            pending = undefined;
        }
    };
}

const getSnapshot = () => hasToken;
const skipSubscription = () => () => {};

export default function useVyvowTokenStatus(enabled = true) {
    const status = useSyncExternalStore(enabled ? subscribe : skipSubscription, getSnapshot, getSnapshot);
    return enabled && status;
}
