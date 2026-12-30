import type {ComponentPropsWithoutRef} from 'react';
import './HelpIcon.css';

type Props = ({as?: never} & ComponentPropsWithoutRef<'button'>)
    | ({as: 'span'} & ComponentPropsWithoutRef<'span'>);

// Forward Tooltip's trigger attributes to the focusable element.
export default function HelpIcon(input: Props) {
    const {className} = input;
    const style = className ? `help-icon-button ${className}` : 'help-icon-button';
    const mark = <span className="help-icon-mark">?</span>;
    if (input.as === 'span') {
        const {as: Tag, ...props} = input;
        return <Tag tabIndex={0} {...props} className={style}>{mark}</Tag>;
    }
    return <button type="button" {...input} className={style}>{mark}</button>;
}
