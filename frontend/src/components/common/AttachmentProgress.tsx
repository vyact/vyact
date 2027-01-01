import {LoaderCircle} from 'lucide-react';
import './AttachmentProgress.css';

export default function AttachmentProgress({message}: {message: string}) {
    return (
        <div className="attachment-progress-overlay" role="status" aria-live="polite">
            <div className="attachment-progress-dialog">
                <LoaderCircle className="attachment-progress-spinner" aria-hidden="true" size={28}/>
                <span>{message}</span>
            </div>
        </div>
    );
}
