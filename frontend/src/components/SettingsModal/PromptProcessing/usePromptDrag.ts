import type {DragEvent} from 'react';
import {useCardDrag} from '../../../hooks/useCardDrag';
import {reorderPromptDraft} from './reorderPromptDraft';
import {canExcludePrompt, type PromptDraft} from './promptProcessingDraft';

export function usePromptDrag(draft: PromptDraft[], onChange: (next: PromptDraft[]) => void) {
    const destination = (id: string) => draft.find(item => item.id === id);
    const enabledAt = (id: string) => destination(id)?.enabled ?? (id === 'included');
    const drag = useCardDrag(draft,
        (source, id) => onChange(reorderPromptDraft(draft, source.id, enabledAt(id), destination(id)?.id)),
        (source, id) => enabledAt(id) || canExcludePrompt(source.id));
    return {...drag,
        over: (event: DragEvent, enabled: boolean, id?: string) => drag.over(event, id ?? (enabled ? 'included' : 'excluded')),
        drop: (event: DragEvent, enabled: boolean, id?: string) => drag.drop(event, id ?? (enabled ? 'included' : 'excluded')),
    };
}
