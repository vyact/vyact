import {afterEach, expect, it, vi} from 'vitest';
import {stockRequest, TradeApiError} from './vyvowStock';

afterEach(() => vi.unstubAllGlobals());

it('only exposes explicit trade errors to the toast', async () => {
    const message = "'씨어스' 종목은 이미 진행 중입니다.";
    const failure = (code: string) => Response.json({code, params: {message}}, {status: 502});
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(failure('trade_api_error'))
        .mockResolvedValueOnce(failure('upstream_error')));
    const submit = () => stockRequest('stock/manual/strategy', 'POST', new AbortController().signal);
    const failureResponse = submit();
    await expect(failureResponse).rejects.toBeInstanceOf(TradeApiError);
    await expect(failureResponse).rejects.toMatchObject({message});
    await expect(submit()).rejects.toThrow('502');
});
