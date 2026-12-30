import {lazy, Suspense, type ComponentProps, type ReactNode} from 'react';

const MemoEditor = lazy(() => import('./MemoEditor'));

export default function LazyMemoEditor({fallback = null, ...props}: ComponentProps<typeof MemoEditor> & {fallback?: ReactNode}) {
    return <Suspense fallback={fallback}><MemoEditor {...props}/></Suspense>;
}
