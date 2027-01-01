import type {DragEvent} from 'react';
import {isAttachmentImage} from '../../utils/attachmentImage';

export function handleComposeDrop(event: DragEvent<HTMLFormElement>, addAttachments: (files: File[]) => void) {
    const files = Array.from(event.dataTransfer.files);
    if (!files.length) return;
    event.preventDefault();
    const inBody = event.target instanceof Element && event.target.closest('.email-editor-body');
    const attachments = inBody ? files.filter(file => !isAttachmentImage(file)) : files;
    if (attachments.length) addAttachments(attachments);
    // Let the editor insert the image portion of a mixed drop.
    if (attachments.length === files.length) event.stopPropagation();
}
