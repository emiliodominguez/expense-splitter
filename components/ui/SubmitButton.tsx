"use client";

import { useState, type MouseEvent, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { Button, type NativeButtonProps } from "./Button";

/**
 * Props for {@link SubmitButton}.
 */
type SubmitButtonProps = Omit<NativeButtonProps, "type" | "href">;

/**
 * Submit button that disables itself while its parent form action is pending.
 * @param props - Button props.
 * @returns The button element.
 */
export function SubmitButton(props: SubmitButtonProps): ReactNode {
    const status = useFormStatus();

    return <Button {...props} type="submit" disabled={status.pending || props.disabled} aria-busy={status.pending || undefined} />;
}

/**
 * Props for {@link ConfirmSubmitButton}.
 */
interface ConfirmSubmitButtonProps extends SubmitButtonProps {
    /** Label shown after the first tap. */
    confirmLabel: ReactNode;
}

/**
 * Destructive submit that needs two taps: the first arms it, the second submits.
 * Cheaper and more mobile-friendly than a modal for low-frequency actions.
 *
 * @param props - Button props.
 * @returns The button element.
 */
export function ConfirmSubmitButton(props: ConfirmSubmitButtonProps): ReactNode {
    const { confirmLabel, children, ...rest } = props;
    const [armed, setArmed] = useState(false);

    /**
     * Arms on first click; lets the submit through on the second.
     * @param event - Click event.
     */
    function handleClick(event: MouseEvent<HTMLButtonElement>): void {
        if (!armed) {
            event.preventDefault();
            setArmed(true);
        }
    }

    /**
     * Disarms when focus leaves the button.
     */
    function handleBlur(): void {
        setArmed(false);
    }

    return (
        <SubmitButton {...rest} onClick={handleClick} onBlur={handleBlur} aria-live="polite">
            {armed ? confirmLabel : children}
        </SubmitButton>
    );
}
