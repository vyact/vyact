import {useEffect, useRef} from 'react';
import {indentWithTab} from '@codemirror/commands';
import {python} from '@codemirror/lang-python';
import {HighlightStyle, indentOnInput, indentUnit, syntaxHighlighting} from '@codemirror/language';
import {Compartment, EditorState} from '@codemirror/state';
import {EditorView, keymap} from '@codemirror/view';
import {tags} from '@lezer/highlight';
import {minimalSetup} from 'codemirror';

const MAX_CODE_LENGTH = 65536;
const pythonHighlighting = syntaxHighlighting(HighlightStyle.define([
    {tag: [tags.keyword, tags.operatorKeyword], color: 'var(--danger)'},
    {tag: [tags.string, tags.special(tags.string)], color: 'var(--success)'},
    {tag: [tags.number, tags.bool, tags.null, tags.standard(tags.name)], color: 'var(--info)'},
    {tag: [tags.definition(tags.name), tags.function(tags.variableName)], color: 'var(--accent)'},
    {tag: tags.comment, color: 'var(--muted)'},
]));

interface Props {
    value: string;
    readOnly: boolean;
    labelledBy: string;
    onChange: (value: string) => void;
}

export default function ScheduledPythonEditor({value, readOnly, labelledBy, onChange}: Props) {
    const host = useRef<HTMLDivElement>(null);
    const editor = useRef<EditorView | null>(null);
    const readOnlyMode = useRef(new Compartment());
    const latest = useRef({value, onChange});

    useEffect(() => {
        latest.current = {value, onChange};
    }, [value, onChange]);

    useEffect(() => {
        if (!host.current) return;
        const view = new EditorView({
            parent: host.current,
            state: EditorState.create({
                doc: latest.current.value,
                extensions: [
                    minimalSetup,
                    keymap.of([indentWithTab]),
                    python(),
                    pythonHighlighting,
                    indentOnInput(),
                    indentUnit.of('    '),
                    EditorState.tabSize.of(4),
                    EditorState.changeFilter.of(transaction => transaction.newDoc.length <= MAX_CODE_LENGTH),
                    readOnlyMode.current.of([]),
                    EditorView.contentAttributes.of({
                        'aria-labelledby': labelledBy,
                        'aria-required': 'true',
                        spellcheck: 'false',
                    }),
                    EditorView.updateListener.of(update => {
                        if (!update.docChanged) return;
                        const code = update.state.doc.toString();
                        if (code !== latest.current.value) latest.current.onChange(code);
                    }),
                ],
            }),
        });
        editor.current = view;
        return () => {
            editor.current = null;
            view.destroy();
        };
    }, [labelledBy]);

    useEffect(() => {
        const view = editor.current;
        if (!view || value === view.state.doc.toString()) return;
        view.dispatch({changes: {from: 0, to: view.state.doc.length, insert: value}, filter: false});
    }, [value]);

    useEffect(() => {
        editor.current?.dispatch({effects: readOnlyMode.current.reconfigure([
            EditorState.readOnly.of(readOnly),
            EditorView.editable.of(!readOnly),
        ])});
    }, [readOnly]);

    return <div ref={host} className="scheduled-tasks-editor"/>;
}
