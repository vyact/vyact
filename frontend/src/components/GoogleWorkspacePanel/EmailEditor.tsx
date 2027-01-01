import {MailBodySelection, selectBodyEnd, signatureStart} from './mailBodySelection';
import AttachmentProgress from '../common/AttachmentProgress';
import {IMAGE_ACCEPT, isAttachmentImage, isHeifImage, prepareImage} from '../../utils/attachmentImage';
import {toast} from '../common/ToastNotifications/ToastNotifications';
import {forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next';
import {getMarkRange, mergeAttributes, Node as TiptapNode} from '@tiptap/core';
import {useEditor, EditorContent, Editor} from '@tiptap/react';
import {Fragment, Node as ProseMirrorNode, Slice} from '@tiptap/pm/model';
import {NodeSelection, Plugin} from '@tiptap/pm/state';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import Link from '@tiptap/extension-link';
import {Table, TableCell, TableHeader, TableRow} from '@tiptap/extension-table';
import {Color, TextStyle} from '@tiptap/extension-text-style';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import {createLowlight, common} from 'lowlight';
import {AlignCenter, AlignLeft, AlignRight, ImagePlus, Link as LinkIcon, Undo2, Redo2, X} from 'lucide-react';
import {MemoTextAlign} from '../MemoModal/MemoTextAlign';
import {RICH_TEXT_IMAGE_INITIAL_HEIGHT, RichTextImage, RichTextImageLayout} from '../common/RichTextImage/RichTextImage';
import ModalOverlay from '../common/ModalOverlay/ModalOverlay';
import './EmailEditor.css';

const lowlight = createLowlight(common);
const COLOR_PRESETS = ['#f5f5f5', '#cc785c', '#d88e73', '#2cba66', '#5b89b8', '#a78bfa', '#f2c94c', '#ef6461'];
const EMAIL_EDITOR_VERTICAL_PADDING = 24;
const MAIL_SIGNATURE_STYLE = 'margin-top: 24px; padding-top: 16px; border-top: 1px solid #d9d9d9; font-family: Arial, Helvetica, sans-serif; font-size: 14px; line-height: 1.6; color: #222222;';

// Keep the photo outside the editable content while allowing the content to flow around it.
const SignatureLayout = TiptapNode.create({
    name: 'signatureLayout',
    group: 'block',
    content: 'signatureImage block+',
    isolating: true,
    parseHTML() {
        return [{tag: 'div[data-signature-layout]'}];
    },
    renderHTML({HTMLAttributes}) {
        return ['div', mergeAttributes(HTMLAttributes, {'data-signature-layout': '', class: 'signature-layout'}), 0];
    },
});

// Reuse the memo's atom node so resizing never competes with the adjacent editable text.
const SignatureImage = RichTextImage.extend({
    name: 'signatureImage',
    addAttributes() {
        return {
            ...this.parent?.(),
            alignment: {
                default: 'left',
                parseHTML: element => element.getAttribute('data-signature-align') || 'left',
                renderHTML: attributes => ({'data-signature-align': attributes.alignment === 'left' ? null : attributes.alignment}),
            },
        };
    },
    parseHTML() {
        return [
            {
                tag: 'div[data-signature-layout] > img',
                priority: 1_000,
                getAttrs: element => ({
                    src: element.getAttribute('src'),
                    alt: element.getAttribute('alt') || '',
                    width: element.getAttribute('width'),
                    imageStyle: element.getAttribute('style'),
                    alignment: element.getAttribute('data-signature-align') || 'left',
                }),
            },
            {
                // Older signatures used the same marker as memo attachments.
                // Keep reading those only inside a signature layout, then write
                // the unambiguous marker below from this point forward.
                tag: 'div[data-signature-layout] > span[data-memo-image]',
                priority: 1_000,
                getAttrs: element => {
                    const image = element.querySelector('img');
                    return image ? {
                        src: image.getAttribute('src'),
                        alt: image.getAttribute('alt') || '',
                        width: element.getAttribute('data-width'),
                        imageStyle: image.getAttribute('style'),
                        alignment: element.getAttribute('data-signature-align') || 'left',
                    } : false;
                },
            },
            {
                tag: 'span[data-signature-image]',
                priority: 1_000,
                getAttrs: element => {
                    const image = element.querySelector('img');
                    return image ? {
                        src: image.getAttribute('src'),
                        alt: image.getAttribute('alt') || '',
                        width: element.getAttribute('data-width'),
                        height: element.getAttribute('data-height'),
                        initialWidth: element.getAttribute('data-initial-width'),
                        initialHeight: element.getAttribute('data-initial-height'),
                        isExpanded: element.getAttribute('data-expanded') === 'true',
                        imageStyle: image.getAttribute('style'),
                        alignment: element.getAttribute('data-signature-align') || 'left',
                    } : false;
                },
            },
        ];
    },
    renderHTML({HTMLAttributes}) {
        const {src, alt, width, height, initialWidth, initialHeight, isExpanded, imageStyle, alignment = 'left'} = HTMLAttributes;
        const imageLayoutStyle = alignment === 'right'
            ? 'display: block; float: right; margin: 0 0 0 18px;'
            : alignment === 'center'
                ? 'display: block; float: none; margin: 0 auto 10px;'
                : 'display: block; float: left; margin: 0 18px 0 0;';
        return ['span', mergeAttributes({
            'data-signature-image': '',
            'data-width': width || null,
            'data-height': height || null,
            'data-initial-width': initialWidth || null,
            'data-initial-height': initialHeight || null,
            'data-expanded': isExpanded ? 'true' : null,
            'data-signature-align': alignment === 'left' ? null : alignment,
            class: 'memo-image-wrapper',
            // This HTML is sent outside the app, so layout must not depend on
            // the editor stylesheet being available in the recipient's client.
            style: `${imageLayoutStyle}max-width: 100%; overflow: hidden; border: 1px solid #e0e0e0; border-radius: 8px;${width ? `width: ${width}px;` : ''}`,
        }), ['img', {
            src,
            alt,
            width: width || null,
            height: height || null,
            loading: 'lazy',
            // Stored source styles may contain an old width/height. Apply the
            // node's resized dimensions last so preview and editor agree.
            style: `display: block;${imageStyle || ''}width: ${height ? 'auto' : '100%'}; max-width: 100%; height: ${height ? `${height}px` : 'auto'};`,
        }]];
    },
});

const MailSignature = TiptapNode.create({
    name: 'mailSignature',
    group: 'block',
    content: 'block+',
    defining: true,
    isolating: true,
    addOptions() {
        return {locked: false};
    },
    parseHTML() {
        return [{tag: 'div[data-mail-signature]'}];
    },
    renderHTML({HTMLAttributes}) {
        return ['div', mergeAttributes(HTMLAttributes, {
            'data-mail-signature': 'true',
            style: MAIL_SIGNATURE_STYLE,
        }), 0];
    },
    addKeyboardShortcuts() {
        if (!this.options.locked) return {} as Record<string, () => boolean>;
        return {
            'Mod-a': () => {
                const {state, view} = this.editor;
                if (signatureStart(state.doc) === state.doc.content.size) return false;
                view.dispatch(state.tr.setSelection(new MailBodySelection(state.doc)));
                return true;
            },
        };
    },
    addProseMirrorPlugins() {
        if (!this.options.locked) return [];
        const getSignatures = (document: ProseMirrorNode) => {
            const signatures: object[] = [];
            document.descendants(node => {
                if (node.type.name === this.name) signatures.push(node.toJSON());
            });
            return signatures;
        };
        return [
            new Plugin({
                props: {
                    attributes: state => ({
                        'data-body-selected': String(state.selection instanceof MailBodySelection),
                    }),
                },
                appendTransaction: (_, _old, state) => {
                    const end = signatureStart(state.doc);
                    if (end === state.doc.content.size || !state.selection.empty || state.selection.from < end) return null;
                    return selectBodyEnd(state.tr);
                },
                filterTransaction: transaction => {
                    if (!transaction.docChanged) return true;
                    return JSON.stringify(getSignatures(transaction.before))
                        === JSON.stringify(getSignatures(transaction.doc));
                },
            }),
        ];
    },
});

const EmailTableCell = TableCell.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            style: {
                default: null,
                parseHTML: element => element.getAttribute('style'),
                renderHTML: attributes => attributes.style ? {style: attributes.style} : {},
            },
        };
    },
});

const normalizeHttpUrl = (value: string): string | null => {
    const trimmedValue = value.trim();
    if (!trimmedValue) return null;
    const normalizedValue = /^https?:\/\//i.test(trimmedValue) ? trimmedValue : `https://${trimmedValue}`;
    try {
        const parsedUrl = new URL(normalizedValue);
        const hasValidHost = parsedUrl.hostname === 'localhost'
            || parsedUrl.hostname.includes('.')
            || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(parsedUrl.hostname);
        return ['http:', 'https:'].includes(parsedUrl.protocol) && hasValidHost ? normalizedValue : null;
    } catch {
        return null;
    }
};

export interface EmailEditorHandle {
    getHTML: () => string;
    setContent: (html: string) => void;
    focus: () => void;
    editor: Editor | null;
}

export interface EmailEditorProps {
    content: string;
    onChange: (html: string) => void;
    placeholder?: string;
    autoFocus?: boolean;
    lockMailSignature?: boolean;
    inlineImages?: boolean;
    onConversionChange?: (busy: boolean) => void;
    /** Ready-to-use srcDoc string for the original email iframe */
    originalHtmlSrcDoc?: string;
}

const EmailEditor = forwardRef<EmailEditorHandle, EmailEditorProps>(({content, onChange, placeholder, autoFocus, lockMailSignature = false, inlineImages = false, onConversionChange, originalHtmlSrcDoc}, ref) => {
    const {t} = useTranslation('main');
    const [isColorOpen, setIsColorOpen] = useState(false);
    const [isLinkOpen, setIsLinkOpen] = useState(false);
    const [linkUrl, setLinkUrl] = useState('');
    const [linkText, setLinkText] = useState('');
    const [isOriginalExpanded, setIsOriginalExpanded] = useState(false);
    const [expandedBodyHeight, setExpandedBodyHeight] = useState<number | null>(null);
    const [originalExpandedOffset, setOriginalExpandedOffset] = useState(0);
    const [originalExpandTop, setOriginalExpandTop] = useState<number | null>(null);
    const colorRef = useRef<HTMLDivElement>(null);
    const linkSelectionRef = useRef({from: 0, to: 0, text: ''});
    const imageInputRef = useRef<HTMLInputElement>(null);
    const isComposingRef = useRef(false);
    const editorBodyRef = useRef<HTMLDivElement>(null);

    const editor = useEditor({
        extensions: [
            StarterKit.configure({codeBlock: false, link: false, trailingNode: {notAfter: ['mailSignature']}}),
            Placeholder.configure({placeholder: placeholder || ''}),
            Link.configure({openOnClick: false, autolink: true}),
            Table.configure({resizable: false, HTMLAttributes: {style: 'border-collapse: collapse; border: 0;'}}),
            TableRow,
            TableHeader,
            EmailTableCell,
            TextStyle,
            Color,
            CodeBlockLowlight.configure({lowlight}),
            MemoTextAlign,
            RichTextImage,
            RichTextImageLayout,
            // Compose mode also needs these nodes to retain the saved signature
            // image. `inlineImages` only controls insertion from the toolbar.
            SignatureImage,
            SignatureLayout,
            MailSignature.configure({locked: lockMailSignature}),
        ],
        content,
        autofocus: autoFocus ? 'end' : false,
        editorProps: {
            clipboardTextParser: (text, context, _plainText, view) => {
                // ProseMirror's default parser collapses consecutive newlines.
                // Preserve each source line, including empty ones. Paragraphs
                // have no extra margin, so the pasted layout matches plain text.
                const {schema} = view.state;
                const paragraphs = text.split(/\r\n?|\n/).map(line => schema.nodes.paragraph.create(
                    null,
                    line ? schema.text(line, context.marks()) : undefined,
                ));
                return Slice.maxOpen(Fragment.fromArray(paragraphs));
            },
        },
        onUpdate: ({editor: e}) => {
            // React state updates during IME composition can cancel Korean/Japanese input.
            if (isComposingRef.current || e.view.composing) return;
            onChange(e.getHTML());
        },
    });

    useImperativeHandle(ref, () => ({
        getHTML: () => editor?.getHTML() || '',
        setContent: (html: string) => {
            editor?.commands.setContent(html);
        },
        focus: () => editor?.commands.focus(),
        editor,
    }), [editor]);

    // Close popovers on outside click
    useEffect(() => {
        const handler = (e: MouseEvent) => {
            if (colorRef.current && !colorRef.current.contains(e.target as Node)) setIsColorOpen(false);
        };
        document.addEventListener('mousedown', handler);
        return () => document.removeEventListener('mousedown', handler);
    }, []);

    useEffect(() => {
        if (!originalHtmlSrcDoc) {
            setIsOriginalExpanded(false);
            setExpandedBodyHeight(null);
            setOriginalExpandedOffset(0);
            return;
        }

        // Measure the collapsed editor first so opening the original email does
        // not reduce the available writing area to the expanded-state minimum.
        const frame = requestAnimationFrame(() => {
            const bodyHeight = editorBodyRef.current?.clientHeight ?? null;
            setExpandedBodyHeight(bodyHeight === null ? null : Math.max(0, bodyHeight - EMAIL_EDITOR_VERTICAL_PADDING));
            setOriginalExpandedOffset(0);
            setIsOriginalExpanded(true);
        });
        return () => cancelAnimationFrame(frame);
    }, [originalHtmlSrcDoc]);

    useEffect(() => {
        if (!editor || !originalHtmlSrcDoc || isOriginalExpanded) {
            setOriginalExpandTop(null);
            return;
        }
        const updatePosition = () => {
            const body = editorBodyRef.current;
            const editorDom = body?.querySelector<HTMLElement>('.tiptap');
            if (!body || !editorDom) return;
            const signature = editorDom.querySelector<HTMLElement>('[data-mail-signature]');
            const bodyBounds = body.getBoundingClientRect();
            const anchor = signature || editorDom;
            const visibleNodes = Array.from(anchor.querySelectorAll<HTMLElement>(
                'img, p, h1, h2, h3, li, blockquote, pre',
            )).filter(node => node.tagName === 'IMG' || Boolean(node.textContent?.trim()));
            const visibleBottom = visibleNodes.reduce((bottom, node) => {
                const bounds = node.getBoundingClientRect();
                if (bounds.width === 0 || bounds.height === 0) return bottom;
                const marginBottom = Number.parseFloat(window.getComputedStyle(node).marginBottom) || 0;
                return Math.max(bottom, bounds.bottom + marginBottom);
            }, 0) || anchor.getBoundingClientRect().bottom;
            const preferredTop = visibleBottom - bodyBounds.top + body.scrollTop + 6;
            setOriginalExpandTop(Math.max(8, preferredTop));
        };
        const observer = new ResizeObserver(updatePosition);
        const body = editorBodyRef.current;
        let images: HTMLImageElement[] = [];
        const frame = requestAnimationFrame(() => {
            const editorDom = body?.querySelector<HTMLElement>('.tiptap');
            if (!body || !editorDom) return;
            observer.observe(editorDom);
            observer.observe(body);
            images = Array.from(editorDom.querySelectorAll('img'));
            images.forEach(image => image.addEventListener('load', updatePosition));
            updatePosition();
        });
        body?.addEventListener('scroll', updatePosition, {passive: true});
        return () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
            body?.removeEventListener('scroll', updatePosition);
            images.forEach(image => image.removeEventListener('load', updatePosition));
        };
    }, [editor, isOriginalExpanded, originalHtmlSrcDoc, content]);

    const handleImageUpload = useCallback(() => {
        imageInputRef.current?.click();
    }, []);

    const [conversions, setConversions] = useState(0);
    useEffect(() => {
        onConversionChange?.(conversions > 0);
    }, [conversions, onConversionChange]);
    useEffect(() => () => onConversionChange?.(false), [onConversionChange]);

    const insertImages = useCallback(async (files: File[]) => {
        if (!editor) return;
        for (const file of files) {
            const converting = isHeifImage(file);
            if (converting) setConversions(count => count + 1);
            try {
                // Paint the status before HEIF decoding occupies the main thread.
                if (converting) await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
                const image = await prepareImage(file);
                const src = await new Promise<string>((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onload = () => resolve(reader.result as string);
                    reader.onerror = reject;
                    reader.readAsDataURL(image);
                });
                if (editor.isDestroyed) return;
                if (inlineImages) {
                    const {selection} = editor.state;
                    if (selection instanceof NodeSelection && selection.node.type.name === 'signatureImage') {
                        editor.commands.command(({tr}) => {
                            tr.setNodeMarkup(selection.from, undefined, {
                                ...selection.node.attrs,
                                src,
                            });
                            return true;
                        });
                        continue;
                    }
                    editor.chain().focus().insertContent({
                        type: 'signatureLayout',
                        content: [
                            {type: 'signatureImage', attrs: {src, width: 180}},
                            {type: 'paragraph'},
                        ],
                    }).focus('end').run();
                    continue;
                }
                const photo = new Image();
                photo.src = src;
                await photo.decode();
                if (editor.isDestroyed) return;
                const width = Math.round(Math.min(360, photo.naturalWidth * 0.75,
                    RICH_TEXT_IMAGE_INITIAL_HEIGHT * photo.naturalWidth / photo.naturalHeight));
                const {doc, selection} = editor.state;
                const end = signatureStart(doc);
                if (lockMailSignature && selection.to > end && end < doc.content.size) {
                    editor.view.dispatch(selectBodyEnd(editor.state.tr));
                }
                const before = editor.state.doc;
                const node = {type: 'memoImage', attrs: {src, width: Math.max(1, width)}};
                // Keep a caret after the last image so the next file cannot replace it.
                const atEnd = editor.state.selection.to >= signatureStart(before) - 1;
                editor.chain().focus().insertContent(atEnd ? [node, {type: 'paragraph'}] : node).run();
                if (editor.state.doc === before) toast.warning(t('fileUpload.failed', {name: file.name}));
            } catch {
                toast.warning(t('fileUpload.failed', {name: file.name}));
            } finally {
                if (converting) setConversions(count => count - 1);
            }
        }
    }, [editor, inlineImages, lockMailSignature, t]);

    const onImageSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
        void insertImages(Array.from(e.target.files ?? []));
        e.target.value = '';
    };

    const handleImages = (event: React.ClipboardEvent | React.DragEvent) => {
        const data = 'clipboardData' in event ? event.clipboardData : event.dataTransfer;
        const files = Array.from(data.files).filter(isAttachmentImage);
        if (!files.length) return;
        event.preventDefault();
        event.stopPropagation();
        if ('dataTransfer' in event && editor && !inlineImages) {
            const {view, state} = editor;
            const hit = view.posAtCoords({left: event.clientX, top: event.clientY});
            const end = signatureStart(state.doc);
            if (hit && hit.pos < end && state.doc.resolve(hit.pos).parent.isTextblock) {
                editor.commands.setTextSelection(hit.pos);
            } else {
                view.dispatch(selectBodyEnd(state.tr));
            }
        }
        void insertImages(files);
    };


    const applyLink = useCallback(() => {
        if (!editor) return;
        const url = linkUrl.trim();
        const text = linkText.trim() || url;
        const selection = linkSelectionRef.current;
        const chain = editor.chain().focus().setTextSelection({from: selection.from, to: selection.to});
        if (url) {
            const href = normalizeHttpUrl(url);
            if (!href) return;
            if (text && (selection.from === selection.to || text !== selection.text)) {
                chain.insertContent({type: 'text', text, marks: [{type: 'link', attrs: {href}}]}).run();
            } else {
                chain.extendMarkRange('link').setLink({href}).run();
            }
            editor.view.dispatch(editor.state.tr.removeStoredMark(editor.schema.marks.link));
        } else {
            chain.extendMarkRange('link').unsetLink().run();
        }
        setIsLinkOpen(false);
        setLinkUrl('');
        setLinkText('');
    }, [editor, linkText, linkUrl]);

    const openLinkPopover = useCallback(() => {
        if (!editor) return;
        const existing = editor.getAttributes('link').href || '';
        const selection = editor.state.selection;
        const linkRange = selection.empty && existing
            ? getMarkRange(selection.$from, editor.schema.marks.link)
            : null;
        const from = linkRange?.from ?? selection.from;
        const to = linkRange?.to ?? selection.to;
        const selectedText = editor.state.doc.textBetween(from, to, ' ');
        linkSelectionRef.current = {from, to, text: selectedText};
        setLinkUrl(existing);
        setLinkText(selectedText);
        setIsLinkOpen(true);
    }, [editor]);

    const setTextAlign = useCallback((textAlign: 'left' | 'center' | 'right') => {
        if (!editor) return;
        if (editor.isActive('memoImage')) {
            editor.commands.updateAttributes('memoImage', {textAlign});
            return;
        }
        const chain = editor.chain().focus();
        ['paragraph', 'heading', 'blockquote', 'listItem'].forEach(type => {
            chain.updateAttributes(type, {textAlign});
        });
        chain.run();
    }, [editor]);

    const focusBodyEnd = useCallback(() => {
        if (!editor) return;
        // A drag can finish over editor padding and trigger the container click.
        // Leave the browser's selection intact instead of moving it to the end.
        const browserSelection = editor.view.dom.ownerDocument.getSelection();
        if (browserSelection && !browserSelection.isCollapsed
            && (editor.view.dom.contains(browserSelection.anchorNode)
                || editor.view.dom.contains(browserSelection.focusNode))) return;
        if (signatureStart(editor.state.doc) < editor.state.doc.content.size) {
            editor.view.dispatch(selectBodyEnd(editor.state.tr));
            editor.view.focus();
            return;
        }
        let lastTextPosition: number | null = null;
        editor.state.doc.descendants((node, position) => {
            if (node.isTextblock && node.textContent.trim()) lastTextPosition = position + 1 + node.content.size;
        });
        if (lastTextPosition !== null) {
            editor.chain().focus().setTextSelection(lastTextPosition).run();
            return;
        }
        editor.commands.focus('end');
    }, [editor]);

    if (!editor) return null;

    const Separator = () => <div className="email-editor-separator"/>;

    return <div className={`email-editor-wrap${lockMailSignature ? ' is-signature-locked' : ''}${originalHtmlSrcDoc ? ' has-original-email' : ''}${isOriginalExpanded ? ' is-original-expanded' : ''}`}>
        <div className="email-editor-toolbar">
            <button type="button" onClick={() => editor.chain().focus().toggleBold().run()} className={editor.isActive('bold') ? 'active' : ''} title={t('googleWorkspace.editorToolbar.bold')}><strong>B</strong></button>
            <button type="button" onClick={() => editor.chain().focus().toggleItalic().run()} className={editor.isActive('italic') ? 'active' : ''} title={t('googleWorkspace.editorToolbar.italic')}><em>I</em></button>
            <button type="button" onClick={() => editor.chain().focus().toggleHeading({level: 1}).run()} className={editor.isActive('heading', {level: 1}) ? 'active' : ''} title={t('googleWorkspace.editorToolbar.heading1')}>H1</button>
            <button type="button" onClick={() => editor.chain().focus().toggleHeading({level: 2}).run()} className={editor.isActive('heading', {level: 2}) ? 'active' : ''} title={t('googleWorkspace.editorToolbar.heading2')}>H2</button>
            <button type="button" onClick={() => editor.chain().focus().toggleHeading({level: 3}).run()} className={editor.isActive('heading', {level: 3}) ? 'active' : ''} title={t('googleWorkspace.editorToolbar.heading3')}>H3</button>
            <Separator/>
            <button type="button" onClick={() => editor.chain().focus().toggleBulletList().run()} className={editor.isActive('bulletList') ? 'active' : ''} title={t('googleWorkspace.editorToolbar.bulletList')}>•</button>
            <button type="button" onClick={() => editor.chain().focus().toggleOrderedList().run()} className={editor.isActive('orderedList') ? 'active' : ''} title={t('googleWorkspace.editorToolbar.numberedList')}>1.</button>
            <button type="button" onClick={() => editor.chain().focus().toggleCodeBlock().run()} className={editor.isActive('codeBlock') ? 'active' : ''} title={t('googleWorkspace.editorToolbar.codeBlock')}>{'<>'}</button>
            <Separator/>
            <div className="email-editor-color-picker" ref={colorRef}>
                <button type="button" onClick={() => setIsColorOpen(o => !o)} title={t('googleWorkspace.editorToolbar.textColor')} aria-expanded={isColorOpen}>
                    <span style={{color: editor.getAttributes('textStyle').color || 'var(--text)'}}>A</span>
                </button>
                {isColorOpen && <div className="email-editor-color-popover">
                    <label className="email-editor-custom-color">
                        <span>{t('googleWorkspace.editorToolbar.customColor')}</span>
                        <input type="color" value={editor.getAttributes('textStyle').color || '#ffffff'} onChange={e => editor.chain().focus().setColor(e.target.value).run()}/>
                    </label>
                    <div className="email-editor-color-presets">
                        {COLOR_PRESETS.map((color, index) => <button key={color} type="button" className={`email-editor-color-swatch email-editor-color-swatch-${index + 1}`} aria-label={t('common:selectColor', {color})} onMouseDown={e => e.preventDefault()} onClick={() => { editor.chain().focus().setColor(color).run(); setIsColorOpen(false); }}/>)}
                    </div>
                </div>}
            </div>
            <Separator/>
            <button type="button" onClick={() => setTextAlign('left')} title={t('googleWorkspace.editorToolbar.alignLeft')}><AlignLeft size={15}/></button>
            <button type="button" onClick={() => setTextAlign('center')} title={t('googleWorkspace.editorToolbar.alignCenter')}><AlignCenter size={15}/></button>
            <button type="button" onClick={() => setTextAlign('right')} title={t('googleWorkspace.editorToolbar.alignRight')}><AlignRight size={15}/></button>
            <Separator/>
            <button type="button" onClick={handleImageUpload} title={t('googleWorkspace.editorToolbar.insertImage')}><ImagePlus size={15}/></button>
            <input ref={imageInputRef} type="file" accept={IMAGE_ACCEPT} hidden onChange={onImageSelected}/>
            <div className="email-editor-link-picker">
                <button type="button" onClick={openLinkPopover} className={editor.isActive('link') ? 'active' : ''} title={t('googleWorkspace.editorToolbar.insertLink')}><LinkIcon size={15}/></button>
            </div>
            <Separator/>
            <button type="button" onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()} title={t('googleWorkspace.editorToolbar.undo')}><Undo2 size={15}/></button>
            <button type="button" onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()} title={t('googleWorkspace.editorToolbar.redo')}><Redo2 size={15}/></button>
        </div>
        <div className="email-editor-viewport">
            {conversions > 0 && <AttachmentProgress contained message={t('fileUpload.convertingImage')}/>}
            <div className="email-editor-body" ref={editorBodyRef} onDragOverCapture={event => {
                if (!event.dataTransfer.types.includes('Files')) return;
                event.preventDefault();
                event.stopPropagation();
                event.dataTransfer.dropEffect = 'copy';
            }} onMouseDownCapture={event => {
                if (!lockMailSignature || event.button !== 0 || event.shiftKey) return;
                const root = editor.view.dom;
                if (event.target !== root && event.target !== root.parentElement) return;
                const signature = root.querySelector('[data-mail-signature]');
                if (!signature || event.clientY < (signature.previousElementSibling?.getBoundingClientRect().bottom ?? 0)) return;
                event.preventDefault();
                editor.view.dispatch(selectBodyEnd(editor.state.tr));
                editor.view.focus();
            }} onDropCapture={handleImages} onClick={event => {
                if (event.target === event.currentTarget) focusBodyEnd();
            }}>
                <div className="email-editor-content" style={isOriginalExpanded && expandedBodyHeight !== null ? {minHeight: expandedBodyHeight} : undefined} onClick={event => {
                    if (event.target === event.currentTarget) focusBodyEnd();
                }}>
                    <EditorContent
                        onPasteCapture={handleImages}
                        editor={editor}
                        onCompositionStart={() => { isComposingRef.current = true; }}
                        onCompositionEnd={() => {
                            isComposingRef.current = false;
                            queueMicrotask(() => onChange(editor.getHTML()));
                        }}
                    />
                </div>
                {originalHtmlSrcDoc && (isOriginalExpanded ? <div className="email-editor-original" style={originalExpandedOffset ? {marginTop: originalExpandedOffset} : undefined}>
                    <iframe aria-label={t('googleWorkspace.originalEmail')} sandbox="allow-same-origin" scrolling="no" srcDoc={originalHtmlSrcDoc} onLoad={e => {
                        const iframe = e.currentTarget;
                        try {
                            const doc = iframe.contentDocument;
                            if (doc) {
                                // Override restrictive table styles from createEmailDocument
                                const fix = doc.createElement('style');
                                fix.textContent = 'table { table-layout: auto !important; } body * { max-width: none; }';
                                doc.head.appendChild(fix);
                            }
                        } catch {
                            // Cross-origin email content cannot be inspected.
                        }
                        const resize = () => { try { const h = iframe.contentDocument?.documentElement.scrollHeight; if (h) iframe.style.height = h + 'px'; } catch { /* The iframe is not accessible. */ } };
                        resize();
                        try { iframe.contentDocument?.querySelectorAll('img').forEach(img => { if (!img.complete) img.addEventListener('load', resize); }); } catch { /* The iframe is not accessible. */ }
                    }}/>
                </div> : <button type="button" className="email-editor-original-expand" style={originalExpandTop === null ? undefined : {top: originalExpandTop}} aria-label={t('googleWorkspace.originalEmail')} title={t('googleWorkspace.originalEmail')} onClick={() => {
                    const collapsedBodyHeight = editorBodyRef.current?.clientHeight ?? null;
                    // Preserve the existing editable area so its auto-positioned
                    // signature remains fixed, then pull only the original-email
                    // block up to the collapsed ellipsis position.
                    setExpandedBodyHeight(collapsedBodyHeight === null ? null : Math.max(0, collapsedBodyHeight - EMAIL_EDITOR_VERTICAL_PADDING));
                    setOriginalExpandedOffset(originalExpandTop === null || collapsedBodyHeight === null ? 0 : originalExpandTop - collapsedBodyHeight);
                    setIsOriginalExpanded(true);
                }}>•••</button>)}
            </div>
        </div>
        {isLinkOpen && <ModalOverlay className="email-editor-link-overlay" onClose={() => setIsLinkOpen(false)} closeOnBackdrop>
            <section className="email-editor-link-dialog">
                <header>
                    <h3>{t('googleWorkspace.editorToolbar.linkDialogTitle')}</h3>
                    <button type="button" aria-label={t('googleWorkspace.close')} onClick={() => setIsLinkOpen(false)}><X aria-hidden="true" size={22}/></button>
                </header>
                <label>
                    <span>{t('googleWorkspace.editorToolbar.url')}</span>
                    <input autoFocus value={linkUrl} onChange={event => setLinkUrl(event.target.value)} placeholder="https://..." onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); applyLink(); } }}/>
                </label>
                <label>
                    <span>{t('googleWorkspace.editorToolbar.displayText')}</span>
                    <input value={linkText} onChange={event => setLinkText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); applyLink(); } }}/>
                </label>
                <footer>
                    <button type="button" className="email-editor-link-cancel" onClick={() => setIsLinkOpen(false)}>{t('googleWorkspace.cancel')}</button>
                    <button type="button" className="email-editor-link-apply" onClick={applyLink} disabled={!normalizeHttpUrl(linkUrl)}>{t('googleWorkspace.editorToolbar.apply')}</button>
                </footer>
            </section>
        </ModalOverlay>}
    </div>;
});

EmailEditor.displayName = 'EmailEditor';
export default EmailEditor;
