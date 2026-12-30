import React, { useEffect } from 'react';

import { api } from '../../services/api';
import { MemoContentViewer } from './MemoContentViewer';

export const MemoViewer: React.FC<{ memoId: string; onEdit?: () => void }> = ({ memoId }) => {
    const [initialHtml, setInitialHtml] = React.useState<string | null>(null);
    useEffect(() => {
        api.getMemo(memoId).then(m => setInitialHtml(m.content_html || ''));
    }, [memoId]);

    return <MemoContentViewer initialHtml={initialHtml} attachments/>;
};
