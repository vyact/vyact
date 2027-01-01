import {vi} from 'vitest';
import type {StockPrompts} from './useStockPrompts';

export const prompts: StockPrompts = {
    menu: 'rank', items: [], panel: null, pending: false, failed: false,
    isEnabled: item => item.enabled, setPanel: vi.fn(), setFailed: vi.fn(),
    load: vi.fn(), save: vi.fn(), toggle: vi.fn(),
};
