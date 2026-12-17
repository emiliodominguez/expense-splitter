"use client";

import { Plus, UserMinus } from "lucide-react";
import { useActionState, useEffect, useId, useRef, type ReactNode } from "react";
import { IDLE, type FormState } from "@/lib/actions/form-state";
import type { TripMember } from "@/lib/domain/summary";
import { useI18n } from "@/lib/i18n/client";
import { Avatar } from "@/components/ui/primitives";
import { SubmitButton } from "@/components/ui/SubmitButton";
import styles from "./MemberManager.module.scss";

/**
 * Props for {@link MemberManager}.
 */
interface MemberManagerProps {
    /** Current members. */
    members: TripMember[];
    /** Viewer id for the "(you)" suffix. */
    viewerId: string | null;
    /** Bound add-member action. */
    addAction: (state: FormState, formData: FormData) => Promise<FormState>;
    /** Bound remove-member actions keyed by member id. */
    removeActions: Record<string, (state: FormState) => Promise<FormState>>;
}

/**
 * Props for {@link MemberRow}.
 */
interface MemberRowProps {
    member: TripMember;
    isViewer: boolean;
    action: (state: FormState) => Promise<FormState>;
}

/**
 * One member with a remove button that reports why removal is refused.
 * @param props - Row props.
 * @returns The row.
 */
function MemberRow(props: MemberRowProps): ReactNode {
    const { t } = useI18n();
    const [state, formAction] = useActionState(props.action, IDLE);

    return (
        <li className={styles.row}>
            <Avatar name={props.member.name} tone={props.member.tone} size={40} />
            <span className={styles.name}>
                {props.member.name}
                {props.isViewer ? <small> {t("common.youSuffix")}</small> : null}
                {state.status === "error" ? (
                    <span className={styles.error} role="alert">
                        {t(state.error)}
                    </span>
                ) : null}
            </span>
            <form action={formAction}>
                <SubmitButton variant="ghost" size="sm" iconOnly icon={<UserMinus />} title={t("settings.remove")}>
                    {`${t("settings.remove")} ${props.member.name}`}
                </SubmitButton>
            </form>
        </li>
    );
}

/**
 * Lists trip members and lets the user add or remove them.
 * @param props - Manager props.
 * @returns The manager.
 */
export function MemberManager(props: MemberManagerProps): ReactNode {
    const { t } = useI18n();
    const inputId = useId();
    const formRef = useRef<HTMLFormElement>(null);
    const [state, formAction] = useActionState(props.addAction, IDLE);

    useEffect(
        function resetOnSuccess() {
            if (state.status === "success") formRef.current?.reset();
        },
        [state],
    );

    return (
        <div className={styles.manager}>
            <ul className={styles.list}>
                {props.members.map(function renderMember(member) {
                    return <MemberRow key={member.id} member={member} isViewer={member.id === props.viewerId} action={props.removeActions[member.id]} />;
                })}
            </ul>
            <form ref={formRef} action={formAction} className={styles.add}>
                <label htmlFor={inputId} className="visually-hidden">
                    {t("settings.personPlaceholder")}
                </label>
                <input
                    id={inputId}
                    name="name"
                    className="input"
                    placeholder={t("settings.personPlaceholder")}
                    maxLength={60}
                    autoComplete="off"
                    aria-invalid={state.status === "error" ? true : undefined}
                    required
                />
                <SubmitButton variant="night" icon={<Plus />}>
                    {t("settings.addPerson")}
                </SubmitButton>
            </form>
            {state.status === "error" ? (
                <p className="field-error" role="alert">
                    {t(state.error)}
                </p>
            ) : null}
        </div>
    );
}
