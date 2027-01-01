import {Schema} from '@tiptap/pm/model';
import {EditorState} from '@tiptap/pm/state';
import {expect, it} from 'vitest';
import {MailBodySelection, selectBodyEnd, signatureStart} from './mailBodySelection';

const schema = new Schema({nodes: {
    doc: {content: 'block+'},
    paragraph: {group: 'block', content: 'text*'},
    text: {},
    memoImage: {group: 'block', atom: true},
    mailSignature: {group: 'block', content: 'paragraph+'},
}});
const signature = schema.node('mailSignature', null, schema.node('paragraph', null, schema.text('Signed')));

it('places the cursor in the existing body paragraph without changing the message', () => {
    const doc = schema.node('doc', null, [schema.node('paragraph', null, schema.text('Hello')), signature]);
    const tr = selectBodyEnd(EditorState.create({doc}).tr);
    expect(tr.docChanged).toBe(false);
    expect(tr.selection.from).toBe(6);
});

it('provides a typing position after an image without editing the signature', () => {
    const doc = schema.node('doc', null, [schema.node('memoImage'), signature]);
    const tr = selectBodyEnd(EditorState.create({doc}).tr);
    expect(tr.doc.lastChild).toBe(signature);
    expect(tr.selection.$from.parent.type.name).toBe('paragraph');
    expect(tr.selection.from).toBe(signatureStart(tr.doc) - 1);
    expect(selectBodyEnd(tr).doc.childCount).toBe(3);
});

it('selects leading and trailing images along with body text and leaves the signature intact', () => {
    const image = schema.node('memoImage');
    const paragraph = schema.node('paragraph', null, schema.text('Body'));
    const doc = schema.node('doc', null, [image, paragraph, image, signature]);
    const tr = EditorState.create({doc}).tr.setSelection(new MailBodySelection(doc));
    expect(tr.selection.content().content.childCount).toBe(3);
    tr.deleteSelection();
    expect(tr.doc.childCount).toBe(1);
    expect(tr.doc.firstChild).toBe(signature);
});
