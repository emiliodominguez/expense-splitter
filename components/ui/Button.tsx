import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import styles from "./Button.module.scss";

/**
 * Visual variants.
 */
export type ButtonVariant = "primary" | "secondary" | "ghost" | "night" | "lime" | "danger";

/**
 * Props shared by link and button renderings.
 */
interface BaseProps {
    /** Visual variant. Defaults to `primary`. */
    variant?: ButtonVariant;
    /** Size. Defaults to `md`. */
    size?: "sm" | "md" | "lg";
    /** Stretch to the container width. */
    block?: boolean;
    /** Leading icon. */
    icon?: ReactNode;
    /** Icon-only button; `label` becomes the accessible name. */
    iconOnly?: boolean;
    /** Extra class names. */
    className?: string;
    /** Content (or accessible name when `iconOnly`). */
    children: ReactNode;
}

/**
 * Button rendered as a Next.js link.
 */
interface LinkButtonProps extends BaseProps {
    href: string;
    prefetch?: boolean;
    /** Render a plain `<a download>` (for files served by route handlers). */
    download?: boolean;
}

/**
 * Button rendered as a `<button>`.
 */
export interface NativeButtonProps extends BaseProps, Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "className"> {
    href?: undefined;
}

/**
 * Builds the class list for a button.
 * @param props - Button props.
 * @returns Space-separated class names.
 */
function buttonClassName(props: BaseProps): string {
    return [
        styles.button,
        styles[props.variant ?? "primary"],
        styles[props.size ?? "md"],
        props.block ? styles.block : "",
        props.iconOnly ? styles.iconOnly : "",
        props.className ?? "",
    ]
        .filter(Boolean)
        .join(" ");
}

/**
 * Renders the inner content (icon + label).
 * @param props - Button props.
 * @returns Content nodes.
 */
function ButtonContent(props: BaseProps): ReactNode {
    return (
        <>
            {props.icon ? (
                <span className={styles.icon} aria-hidden="true">
                    {props.icon}
                </span>
            ) : null}
            {props.iconOnly ? <span className="visually-hidden">{props.children}</span> : <span className={styles.label}>{props.children}</span>}
        </>
    );
}

/**
 * Pill-shaped button. Renders a `<Link>` when `href` is set, otherwise a `<button>`.
 * @param props - Link or button props.
 * @returns The button element.
 */
export function Button(props: LinkButtonProps | NativeButtonProps): ReactNode {
    if (props.href !== undefined && props.download) {
        return (
            <a href={props.href} download className={buttonClassName(props)}>
                <ButtonContent {...props} />
            </a>
        );
    }

    if (props.href !== undefined) {
        return (
            <Link href={props.href} prefetch={props.prefetch} className={buttonClassName(props)}>
                <ButtonContent {...props} />
            </Link>
        );
    }

    const { variant, size, block, icon, iconOnly, className, children, type, ...rest } = props;

    return (
        <button type={type ?? "button"} className={buttonClassName({ variant, size, block, iconOnly, className, children })} {...rest}>
            <ButtonContent icon={icon} iconOnly={iconOnly}>
                {children}
            </ButtonContent>
        </button>
    );
}
