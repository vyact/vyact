import type {Node} from '@tiptap/pm/model';
import {Selection, TextSelection, type Transaction} from '@tiptap/pm/state';

export function signatureStart(doc: Node) {
    let start = doc.content.size;
    doc.forEach((node, offset) => {
        if (node.type.name === 'mailSignature') start = Math.min(start, offset);
    });
    return start;
}

// A block image may have replaced the only paragraph before the signature.
export function selectBodyEnd(tr: Transaction) {
    const end = signatureStart(tr.doc);
    const previous = tr.doc.resolve(end).nodeBefore;
    if (!previous?.isTextblock) {
        tr.insert(end, tr.doc.type.schema.nodes.paragraph.create());
        return tr.setSelection(TextSelection.create(tr.doc, end + 1));
    }
    return tr.setSelection(TextSelection.create(tr.doc, end - 1));
}

// Text selections cannot start before a leading block image.
export class MailBodySelection extends Selection {
    constructor(doc: Node) {
        super(doc.resolve(0), doc.resolve(signatureStart(doc)));
    }

    eq(other: Selection) {
        return other instanceof MailBodySelection && other.to === this.to;
    }

    map(doc: Node): MailBodySelection {
        return new MailBodySelection(doc);
    }

    toJSON() {
        return {type: 'mailBody'};
    }

    static fromJSON(doc: Node) {
        return new MailBodySelection(doc);
    }
}

Selection.jsonID('mailBody', MailBodySelection);
