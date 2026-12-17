import {createElement, type ComponentProps} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import type CustomSelect from '../CustomSelect/CustomSelect';
import ModelSelector from './ModelSelector';
import {ai4AllDefaultHeader} from '../../constants/ai4all';

const select = vi.hoisted(() => vi.fn<(props: ComponentProps<typeof CustomSelect>) => null>(() => null));
vi.mock('../CustomSelect/CustomSelect', () => ({default: select}));
vi.mock('../DecisionModelSettingsModal/DecisionConnectionModal', () => ({default: () => null}));
vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));

it('offers both AI for All models and switches without a local download', () => {
    const onModelChange = vi.fn();
    renderToStaticMarkup(createElement(ModelSelector, {
        currentProvider: 'ai4all', selectedModel: 'SKT', installed: ['local-model'],
        decisionInstalled: [], decisionModel: '', mtpSupported: [], mtpActive: null,
        dflash2Supported: [], dflash2Active: null, visionSupported: [], audioSupported: [],
        onModelChange, onModelDelete: vi.fn(), onModelSettingsOpen: vi.fn(), onProviderSettingsOpen: vi.fn(),
        onDecisionModelChange: vi.fn(), onDecisionConnectionsChanged: vi.fn(), onDecisionSettingsOpen: vi.fn(),
    }));
    const props = select.mock.calls[0][0];
    expect(props.options).toEqual([{value: 'Kakao', label: 'ai4all.kakao'}, {value: 'SKT', label: 'ai4all.skt'}, {value: 'KT', label: 'ai4all.kt'}]);
    expect(props.value).toBe('SKT');
    expect(props.searchable).toBe(false);
    expect(props.searchAction).toBeUndefined();
    props.onChange('KT');
    expect(onModelChange).toHaveBeenCalledWith('KT', false);
    expect(ai4AllDefaultHeader('KT')).toBe('');
    props.onChange('Kakao');
    expect(onModelChange).toHaveBeenCalledWith('Kakao', false);
    expect(ai4AllDefaultHeader('SKT')).toBe('Cookie');
    expect(ai4AllDefaultHeader('Kakao')).toBe('Authorization');
});

it('selects custom connections by provider ID even when they share a model', () => {
    const options = [{value: 'custom:a', label: 'Team A'}, {value: 'custom:b', label: 'Team B'}];
    const customConnections = {options, select: vi.fn(), edit: vi.fn(), manage: vi.fn()};
    const onModelChange = vi.fn();
    renderToStaticMarkup(createElement(ModelSelector, {
        currentProvider: 'custom:b', selectedModel: 'shared-model', installed: ['local-model'], customConnections,
        decisionInstalled: [], decisionModel: '', mtpSupported: [], mtpActive: null,
        dflash2Supported: [], dflash2Active: null, visionSupported: [], audioSupported: [],
        onModelChange, onModelDelete: vi.fn(), onModelSettingsOpen: vi.fn(), onProviderSettingsOpen: vi.fn(),
        onDecisionModelChange: vi.fn(), onDecisionConnectionsChanged: vi.fn(), onDecisionSettingsOpen: vi.fn(),
    }));
    const props = select.mock.calls.at(-1)![0];
    expect(props.value).toBe('custom:b');
    expect(props.options).toEqual(options);
    expect(renderToStaticMarkup(props.renderTrigger?.('Team B', false))).toContain('Team B');
    expect(props.footer).toBeUndefined();
    expect(props.searchable).toBe(true);
    expect(renderToStaticMarkup(props.searchAction)).toContain('customProvider.manageTitle');
    props.onChange('custom:a');
    expect(customConnections.select).toHaveBeenCalledWith('custom:a');
    expect(onModelChange).not.toHaveBeenCalled();
});
