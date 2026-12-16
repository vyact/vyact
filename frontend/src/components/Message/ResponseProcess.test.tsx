import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {expect, it, vi} from 'vitest';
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
