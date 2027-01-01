import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
import {getAnalysisStatus} from '../../utils/toolActivity';
import ResponseProcess from './ResponseProcess';

vi.mock('react-i18next', () => ({useTranslation: () => ({t: (key: string) => key})}));
vi.mock('../../utils/markdownUtils', () => ({}));

it('shows the current analysis after web search only until the answer starts', () => {
    const render = (hasResponseContent: boolean) => renderToStaticMarkup(createElement(ResponseProcess, {
        isStreaming: true,
        hasResponseContent,
        activities: [
            {group: 'analysis', phase: 'judging', label: 'initial'},
            {group: 'tool', phase: 'completed', name: 'web_search', label: 'done'},
            {group: 'analysis', phase: 'judging', label: 'toolActivity.thinking'},
        ],
    }));
    const waiting = render(false);
    expect(waiting).toContain('toolActivity.browserSearchCompleted');
    expect(waiting).toContain('toolActivity.thinking');
    expect(waiting).not.toContain('initial');
    expect(render(true)).not.toContain('toolActivity.thinking');
});

it('uses the expandable timer before the first tool event and during analysis', () => {
    const render = (label?: string) => renderToStaticMarkup(createElement(ResponseProcess, {
        isStreaming: true, requestElapsedLabel: '15s',
        activities: label ? [{group: 'analysis', phase: 'judging', label}] : [],
    }));
    expect(render()).toContain('toolActivity.preparingResponse');
    expect(render()).toContain('toolActivity.workingFor');
    expect(render('analyzing')).toContain('aria-expanded="true"');
    expect(render('analyzing')).toContain('analyzing');
});

it('keeps completed tools collapsed after the response arrives', () => {
    const html = renderToStaticMarkup(createElement(ResponseProcess, {
        hasResponseContent: true, requestElapsedLabel: '15s',
        activities: [{group: 'tool', phase: 'completed', name: 'web_search', label: 'done'}],
    }));
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('toolActivity.workedFor');
});

it('shows only the latest SKT preparation step and clears it when the response finishes', () => {
    const steps = ['understanding', 'outlining'].map(activity => getAnalysisStatus({activity}, (...[key]) => key));
    const render = (isStreaming: boolean) => renderToStaticMarkup(createElement(ResponseProcess, {
        isStreaming, activities: steps, toolStatus: steps[1],
    }));
    const waiting = render(true);
    expect(waiting).toContain('toolActivity.outlineResponse');
    expect(waiting).not.toContain('toolActivity.analyzing');
    expect(render(false)).toBe('');
});
