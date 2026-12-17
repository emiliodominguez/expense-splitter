import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./PageHeading.module.scss";

/**
 * Props for {@link PageHeading}.
 */
interface PageHeadingProps {
    /** Page title. */
    title: string;
    /** Small line above the title. */
    eyebrow?: ReactNode;
    /** Line below the title. */
    subtitle?: ReactNode;
    /** Back link target and accessible label. */
    back?: { href: string; label: string };
    /** Right-aligned actions. */
    actions?: ReactNode;
}

/**
 * Page title row used by every trip page.
 * @param props - Heading props.
 * @returns The heading element.
 */
export function PageHeading(props: PageHeadingProps): ReactNode {
    return (
        <div className={styles.heading}>
            {props.back ? (
                <Link href={props.back.href} className={styles.back}>
                    <ArrowLeft size={20} aria-hidden="true" />
                    <span className="visually-hidden">{props.back.label}</span>
                </Link>
            ) : null}
            <div className={styles.text}>
                {props.eyebrow ? <div className={styles.eyebrow}>{props.eyebrow}</div> : null}
                <h1 className={styles.title}>{props.title}</h1>
                {props.subtitle ? <p className={styles.subtitle}>{props.subtitle}</p> : null}
            </div>
            {props.actions ? <div className={styles.actions}>{props.actions}</div> : null}
        </div>
    );
}
