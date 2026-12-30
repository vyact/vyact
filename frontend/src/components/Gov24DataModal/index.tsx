import {lazy, Suspense, type ComponentProps} from 'react';

const Gov24DataModal = lazy(() => import('./Gov24DataModal'));

export default function LazyGov24DataModal(props: ComponentProps<typeof Gov24DataModal>) {
    if (!props.isOpen) return null;
    return <Suspense fallback={null}><Gov24DataModal {...props}/></Suspense>;
}
