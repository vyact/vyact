import {LoaderCircle} from 'lucide-react';
import {createPortal} from 'react-dom';
import './AttachmentProgress.css';

export default function AttachmentProgress({message, contained = false}: {message: string; contained?: boolean}) {
    const overlay = (
        <div className="attachment-progress-overlay" role="status" aria-live="polite">
            <div className="attachment-progress-dialog">
                <LoaderCircle className="attachment-progress-spinner" aria-hidden="true" size={28}/>
                <span>{message}</span>
            </div>
        </div>
    );
    return contained ? overlay : createPortal(overlay, document.body);
}
