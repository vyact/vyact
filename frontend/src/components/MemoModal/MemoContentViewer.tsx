import React, { useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Link from '@tiptap/extension-link';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight';
import { MemoTextAlign } from './MemoTextAlign';
import { MemoAttachment } from './MemoAttachmentNodes';
import { RichTextImage } from '../common/RichTextImage/RichTextImage';
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details';
import { Table, TableRow, TableHeader, TableCell } from '@tiptap/extension-table';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';

import ImageViewer from '../ImageViewer/ImageViewer';
import './MemoModal.css';
import { lowlight } from './memoLowlight';

export function MemoContentViewer({initialHtml, attachments = false}: {initialHtml: string | null; attachments?: boolean}) {
    const { t } = useTranslation('main');
    const [viewerIndex, setViewerIndex] = React.useState<number | null>(null);
    const viewerRef2 = React.useRef<HTMLDivElement>(null);

    const viewerEditor = useEditor({
        immediatelyRender: false,
        extensions: [
            StarterKit.configure({ codeBlock: false, link: false }),
            CodeBlockLowlight.configure({ lowlight }),
            Details.configure({
                persist: true,
                openClassName: 'is-open',
            }),
            DetailsSummary,
            DetailsContent,
            Table.configure({ resizable: false }),
            MemoTextAlign,
            TableRow,
            TableHeader,
            TableCell,
            TaskList,
            TaskItem.configure({ nested: true }),
            Link.configure({ HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer' } }),
            TextStyle,
            Color,
            ...(attachments ? [RichTextImage, MemoAttachment] : []),
        ],
        content: initialHtml ?? '',
        editable: false,
    }, [initialHtml, attachments]);

    const memoImages = React.useMemo(() => {
        if (!attachments || !initialHtml) return [];
        const document = new DOMParser().parseFromString(initialHtml, 'text/html');
        return Array.from(document.querySelectorAll('img[data-memo-image], [data-memo-image] img'))
            .map(image => ({ src: image.getAttribute('src') || '', alt: image.getAttribute('alt') || '' }))
            .filter(image => image.src);
    }, [initialHtml, attachments]);

    const handleViewerClick = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement;
        const summary = target.closest('summary');
        if (summary) {
            summary.closest('[data-type="details"]')?.querySelector<HTMLButtonElement>(':scope > button')?.click();
            return;
        }
        const image = target.closest('img');
        if (!image) return;
        const index = memoImages.findIndex(item => item.src === image.getAttribute('src'));
        if (index < 0) return;
        event.preventDefault();
        setViewerIndex(index);
    }, [memoImages]);

    // 코드블럭 복사 버튼
    useEffect(() => {
        if (!viewerRef2.current) return;
        const preBlocks = viewerRef2.current.querySelectorAll<HTMLElement>('pre');
        preBlocks.forEach((pre: HTMLElement) => {
            if (pre.querySelector('.memo-code-copy')) return;
            const btn = document.createElement('button');
            btn.className = 'memo-code-copy';
            btn.textContent = t('memoModal.copy');
            btn.onclick = () => {
                const code = pre.querySelector('code');
                navigator.clipboard?.writeText(code?.innerText || '');
                btn.textContent = t('memoModal.copied');
                setTimeout(() => { btn.textContent = t('memoModal.copy'); }, 1500);
            };
            pre.style.position = 'relative';
            pre.appendChild(btn);
        });
    }, [t, viewerEditor, initialHtml]);

    return (
        <div className="memo-viewer">
            <div ref={viewerRef2} className="memo-viewer-content" onClickCapture={handleViewerClick}>
                <EditorContent editor={viewerEditor} />
            </div>
            {viewerIndex !== null && memoImages.length > 0 && (
                <ImageViewer
                    images={memoImages}
                    currentIndex={viewerIndex}
                    onClose={() => setViewerIndex(null)}
                    onIndexChange={setViewerIndex}
                />
            )}
        </div>
    );
}
