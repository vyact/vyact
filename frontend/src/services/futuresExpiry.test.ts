import {afterEach, expect, it, vi} from 'vitest';
import {cachedExpiry, loadExpiry} from './futuresExpiry';
import {stockRequest} from './vyvowStock';

vi.mock('./vyvowStock', () => ({stockRequest: vi.fn()}));

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.resetAllMocks();
});

it('shares a request and reuses the stored date through midnight in Seoul', async () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {getItem: store.get.bind(store), setItem: store.set.bind(store)});
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2027-03-10T00:00:00Z'));
    vi.mocked(stockRequest).mockResolvedValueOnce('2027-03-11').mockResolvedValueOnce('2027-06-10');
    await Promise.all([loadExpiry(), loadExpiry()]);
    vi.setSystemTime(new Date('2027-03-11T14:59:59Z'));
    expect(cachedExpiry()).toBe('2027-03-11');
    expect(await loadExpiry()).toBe('2027-03-11');
    expect(stockRequest).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date('2027-03-11T15:00:00Z'));
    expect(cachedExpiry()).toBeNull();
    expect(await loadExpiry()).toBe('2027-06-10');
    expect(stockRequest).toHaveBeenCalledTimes(2);
});

it('ignores invalid cache entries and does not persist stale or empty responses', async () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', {getItem: () => '2099-02-30', setItem});
    vi.mocked(stockRequest).mockResolvedValueOnce(null).mockResolvedValueOnce('2000-01-01');
    expect(await loadExpiry()).toBeNull();
    expect(await loadExpiry()).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
});
