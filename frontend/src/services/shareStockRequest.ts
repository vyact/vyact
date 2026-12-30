// Share only pending reads. A completed quote must never mask a subsequent refresh.
type Pending<T> = {controller: AbortController; promise: Promise<T>; readers: number};

export function stockRequestPool<T>() {
    const pending = new Map<string, Pending<T>>();
    return (key: string, signal: AbortSignal, load: (signal: AbortSignal) => Promise<T>): Promise<T> => {
        if (signal.aborted) return Promise.reject(signal.reason);
        let entry = pending.get(key);
        if (!entry) {
            const controller = new AbortController();
            const promise = load(controller.signal).finally(() => {
                if (pending.get(key)?.controller === controller) pending.delete(key);
            });
            entry = {controller, promise, readers: 0};
            pending.set(key, entry);
        }
        const shared = entry;
        shared.readers++;
        return new Promise<T>((resolve, reject) => {
            const cancel = () => {
                if (--shared.readers === 0 && pending.get(key) === shared) {
                    pending.delete(key);
                    shared.controller.abort();
                }
                reject(signal.reason);
            };
            signal.addEventListener('abort', cancel, {once: true});
            shared.promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
        });
    };
}
