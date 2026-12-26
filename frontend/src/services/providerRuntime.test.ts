import {afterEach, expect, it, vi} from 'vitest';
import {api, type ProviderRuntimePrompt} from './api';

vi.mock('../i18n', async () => ({default: (await import('i18next')).default}));
afterEach(() => vi.unstubAllGlobals());

it('waits for consent and allows skipping after a failed runtime update', async () => {
    const status = {status: 'update_available', packages: [{name: 'omlx'}]};
    const fetch = vi.fn()
        .mockResolvedValueOnce(Response.json({runtime_prompt: status}))
        .mockResolvedValueOnce(Response.json({detail: 'runtime_install_failed'}, {status: 500}))
        .mockResolvedValueOnce(Response.json({ok: true}));
    vi.stubGlobal('fetch', fetch);
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const prompt = new Promise<ProviderRuntimePrompt>(resolve => {
        events.addEventListener('vyact:provider-runtime-prompt', event =>
            resolve((event as CustomEvent<ProviderRuntimePrompt>).detail));
    });
    const selection = api.selectProvider('vyact');
    const {choose, status: shown} = await prompt;
    expect(shown).toEqual(status);
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(choose(true)).rejects.toMatchObject({status: 500});
    await choose(false);
    await expect(selection).resolves.toEqual({ok: true});
    expect(fetch.mock.calls.map(([, options]) => JSON.parse(options.body).runtime_choice))
        .toEqual([undefined, 'update', 'skip']);
});
