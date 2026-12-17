"use client";

import { Calculator, Check, Plus, ReceiptText, Trash2 } from "lucide-react";
import { useActionState, useId, useMemo, useState, type ChangeEvent, type ReactNode } from "react";
import { IDLE, type FormState } from "@/lib/actions/form-state";
import { CATEGORY_IDS, type CategoryId } from "@/lib/domain/categories";
import { allocateEvenly, currencyExponent, parseAmount } from "@/lib/domain/money";
import type { TripMember } from "@/lib/domain/summary";
import { useI18n } from "@/lib/i18n/client";
import type { MessageKey } from "@/lib/i18n/dictionaries";
import { Avatar, CategoryIcon } from "@/components/ui/primitives";
import { ConfirmSubmitButton, SubmitButton } from "@/components/ui/SubmitButton";
import styles from "./ExpenseForm.module.scss";

/**
 * Editable values of an expense, as strings for inputs.
 */
export interface ExpenseFormValues {
    title: string;
    amount: string;
    category: CategoryId;
    paidById: string;
    spentOn: string;
    note: string;
    splitMode: "equal" | "exact";
    participants: string[];
    exact: Record<string, string>;
}

/**
 * Props for {@link ExpenseForm}.
 */
interface ExpenseFormProps {
    /** Trip currency. */
    currency: string;
    /** Trip members in display order. */
    members: TripMember[];
    /** Viewer id, for the "(you)" suffix. */
    viewerId: string | null;
    /** Initial values. */
    initial: ExpenseFormValues;
    /** Bound save action. */
    action: (state: FormState, formData: FormData) => Promise<FormState>;
    /** Bound delete action (edit mode only). */
    deleteAction?: () => Promise<void>;
}

/**
 * Returns the currency symbol for the amount prefix.
 * @param currency - ISO 4217 code.
 * @param locale - BCP 47 locale.
 * @returns The narrow symbol (e.g. "€").
 */
function currencySymbol(currency: string, locale: string): string {
    const parts = new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0);

    return (
        parts.find(function isCurrency(part) {
            return part.type === "currency";
        })?.value ?? currency
    );
}

/**
 * Add/edit expense form with live split preview.
 * @param props - Form props.
 * @returns The form.
 */
export function ExpenseForm(props: ExpenseFormProps): ReactNode {
    const i18n = useI18n();
    const { t, tp, money } = i18n;
    const formId = useId();
    const [state, formAction] = useActionState(props.action, IDLE);
    const [values, setValues] = useState<ExpenseFormValues>(props.initial);
    const isEdit = Boolean(props.deleteAction);
    const fieldErrors = state.status === "error" ? (state.fields ?? {}) : {};

    const total = parseAmount(values.amount, props.currency);
    const selected = useMemo(
        function orderSelected() {
            const chosen = new Set(values.participants);

            return props.members.filter(function isChosen(member) {
                return chosen.has(member.id);
            });
        },
        [values.participants, props.members],
    );

    const equalParts = total && selected.length ? allocateEvenly(total, selected.length) : [];
    const remainder = total && selected.length ? total % selected.length : 0;
    const exactSum = selected.reduce(function add(sum, member) {
        return sum + (parseAmount(values.exact[member.id] ?? "", props.currency) ?? 0);
    }, 0);
    const exactDelta = (total ?? 0) - exactSum;

    /**
     * Updates one field.
     * @param key - Field name.
     * @param value - New value.
     */
    function update<K extends keyof ExpenseFormValues>(key: K, value: ExpenseFormValues[K]): void {
        setValues(function merge(previous) {
            return { ...previous, [key]: value };
        });
    }

    /**
     * Generic text input handler using the input's `data-field`.
     * @param event - Change event.
     */
    function handleText(event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>): void {
        update(event.currentTarget.dataset.field as "title" | "amount" | "spentOn" | "note", event.currentTarget.value);
    }

    /**
     * Toggles a participant.
     * @param event - Checkbox change event.
     */
    function handleParticipant(event: ChangeEvent<HTMLInputElement>): void {
        const memberId = event.currentTarget.value;
        const checked = event.currentTarget.checked;

        setValues(function toggle(previous) {
            const next = new Set(previous.participants);

            if (checked) next.add(memberId);
            else next.delete(memberId);

            return { ...previous, participants: Array.from(next) };
        });
    }

    /**
     * Selects everyone, or nobody when everyone is already selected.
     */
    function toggleAll(): void {
        update(
            "participants",
            selected.length === props.members.length
                ? []
                : props.members.map(function toId(member) {
                      return member.id;
                  }),
        );
    }

    /**
     * Updates an exact share input.
     * @param event - Change event.
     */
    function handleExact(event: ChangeEvent<HTMLInputElement>): void {
        const memberId = event.currentTarget.dataset.member ?? "";
        const value = event.currentTarget.value;

        setValues(function merge(previous) {
            return { ...previous, exact: { ...previous.exact, [memberId]: value } };
        });
    }

    /**
     * Pre-fills exact inputs with the equal split when switching modes, so the user only adjusts.
     * @param event - Radio change event.
     */
    function handleSplitMode(event: ChangeEvent<HTMLInputElement>): void {
        const mode = event.currentTarget.value === "exact" ? "exact" : "equal";

        setValues(function merge(previous) {
            if (mode === "equal" || !total || !selected.length) return { ...previous, splitMode: mode };

            const exponent = currencyExponent(props.currency);
            const exact = { ...previous.exact };

            selected.forEach(function prefill(member, index) {
                if (!exact[member.id]) exact[member.id] = (equalParts[index] / 10 ** exponent).toFixed(exponent);
            });

            return { ...previous, splitMode: mode, exact };
        });
    }

    /**
     * Display name with "(you)" suffix for the viewer.
     * @param member - Member.
     * @returns Label.
     */
    function labelOf(member: TripMember): string {
        return member.id === props.viewerId ? `${member.name} ${t("common.youSuffix")}` : member.name;
    }

    return (
        <div className={styles.wrapper}>
            <form id={formId} action={formAction} className={styles.form} noValidate>
                <div className={styles.columnMain}>
                    {/* ------------------------------------------------ Amount */}
                    <section className={styles.amountCard}>
                        <label htmlFor={`${formId}-amount`} className={styles.amountLabel}>
                            {t("expenseForm.amount")}
                        </label>
                        <div className={styles.amountRow}>
                            <span className={styles.currency} aria-hidden="true">
                                {currencySymbol(props.currency, i18n.intlLocale)}
                            </span>
                            <input
                                id={`${formId}-amount`}
                                name="amount"
                                data-field="amount"
                                className={styles.amountInput}
                                inputMode="decimal"
                                autoComplete="off"
                                placeholder="0"
                                value={values.amount}
                                onChange={handleText}
                                aria-invalid={fieldErrors.amount ? true : undefined}
                                autoFocus={!isEdit}
                                required
                            />
                        </div>
                        <div className={styles.titleField}>
                            <ReceiptText size={18} aria-hidden="true" />
                            <label htmlFor={`${formId}-title`} className="visually-hidden">
                                {t("expenseForm.whatFor")}
                            </label>
                            <input
                                id={`${formId}-title`}
                                name="title"
                                data-field="title"
                                className={styles.titleInput}
                                placeholder={t("expenseForm.whatForPlaceholder")}
                                value={values.title}
                                onChange={handleText}
                                maxLength={80}
                                aria-invalid={fieldErrors.title ? true : undefined}
                                required
                            />
                        </div>
                    </section>

                    {/* ------------------------------------------------ Category */}
                    <fieldset className={styles.section}>
                        <legend className={styles.sectionTitle}>{t("expenseForm.category")}</legend>
                        <div className={styles.chips}>
                            {CATEGORY_IDS.map(function renderCategory(category) {
                                return (
                                    <label key={category} className={styles.chip}>
                                        <input
                                            type="radio"
                                            name="category"
                                            value={category}
                                            checked={values.category === category}
                                            onChange={function select() {
                                                update("category", category);
                                            }}
                                        />
                                        <CategoryIcon category={category} size={30} />
                                        {t(`category.${category}` as MessageKey)}
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>

                    {/* ------------------------------------------------ Paid by */}
                    <fieldset className={styles.section}>
                        <legend className={styles.sectionTitle}>{t("expenseForm.paidBy")}</legend>
                        <div className={styles.chips}>
                            {props.members.map(function renderPayer(member) {
                                return (
                                    <label key={member.id} className={styles.chip}>
                                        <input
                                            type="radio"
                                            name="paidById"
                                            value={member.id}
                                            checked={values.paidById === member.id}
                                            onChange={function select() {
                                                update("paidById", member.id);
                                            }}
                                        />
                                        <Avatar name={member.name} tone={member.tone} size={30} />
                                        {labelOf(member)}
                                    </label>
                                );
                            })}
                        </div>
                        {fieldErrors.paidById ? <p className="field-error">{t(fieldErrors.paidById)}</p> : null}
                    </fieldset>

                    {/* ------------------------------------------------ Details */}
                    <section className={`${styles.section} ${styles.details}`}>
                        <div className="field">
                            <label className="field-label" htmlFor={`${formId}-date`}>
                                {t("expenseForm.date")}
                            </label>
                            <input
                                id={`${formId}-date`}
                                type="date"
                                name="spentOn"
                                data-field="spentOn"
                                className="input"
                                value={values.spentOn}
                                onChange={handleText}
                                aria-invalid={fieldErrors.spentOn ? true : undefined}
                                required
                            />
                        </div>
                        <div className="field">
                            <label className="field-label" htmlFor={`${formId}-note`}>
                                {t("expenseForm.note")} <span className="field-hint">· {t("common.optional")}</span>
                            </label>
                            <input id={`${formId}-note`} name="note" data-field="note" className="input" value={values.note} onChange={handleText} maxLength={280} />
                        </div>
                    </section>
                </div>

                <div className={styles.columnSide}>
                    {/* ------------------------------------------------ Split */}
                    <fieldset className={`${styles.section} ${styles.splitCard}`}>
                        <div className={styles.splitHeader}>
                            <legend className={styles.splitTitle}>
                                {t("expenseForm.splitWith")}
                                <span className={styles.count}>{t("expenseForm.selected", { count: selected.length })}</span>
                            </legend>
                            <button type="button" className={styles.linkButton} onClick={toggleAll}>
                                {selected.length === props.members.length ? t("expenseForm.deselectAll") : t("expenseForm.selectAll")}
                            </button>
                        </div>

                        <div className={styles.people}>
                            {props.members.map(function renderParticipant(member) {
                                return (
                                    <label key={member.id} className={styles.person}>
                                        <input type="checkbox" name="participant" value={member.id} checked={values.participants.includes(member.id)} onChange={handleParticipant} />
                                        <span className={styles.personAvatar}>
                                            <Avatar name={member.name} tone={member.tone} size={56} />
                                            <span className={styles.personCheck} aria-hidden="true">
                                                <Check size={14} strokeWidth={3.2} />
                                            </span>
                                        </span>
                                        <span className={styles.personName}>{labelOf(member)}</span>
                                    </label>
                                );
                            })}
                        </div>

                        <div className={styles.segmented} role="radiogroup" aria-label={t("expenseForm.splitWith")}>
                            <label>
                                <input type="radio" name="splitMode" value="equal" checked={values.splitMode === "equal"} onChange={handleSplitMode} />
                                <span>{t("expenseForm.equal")}</span>
                            </label>
                            <label>
                                <input type="radio" name="splitMode" value="exact" checked={values.splitMode === "exact"} onChange={handleSplitMode} />
                                <span>{t("expenseForm.exact")}</span>
                            </label>
                        </div>

                        {values.splitMode === "exact" ? (
                            <div className={styles.exactList}>
                                {selected.map(function renderExact(member) {
                                    return (
                                        <label key={member.id} className={styles.exactRow}>
                                            <Avatar name={member.name} tone={member.tone} size={32} />
                                            <span className={styles.exactName}>{labelOf(member)}</span>
                                            <input
                                                name={`share:${member.id}`}
                                                data-member={member.id}
                                                className={`input ${styles.exactInput}`}
                                                inputMode="decimal"
                                                autoComplete="off"
                                                placeholder="0"
                                                value={values.exact[member.id] ?? ""}
                                                onChange={handleExact}
                                            />
                                        </label>
                                    );
                                })}
                            </div>
                        ) : null}
                    </fieldset>

                    {/* ------------------------------------------------ Summary */}
                    <section className={styles.summary} aria-live="polite">
                        {values.splitMode === "equal" ? (
                            <>
                                <div className={styles.summaryRow}>
                                    <span className={styles.summaryLabel}>
                                        <Calculator size={16} aria-hidden="true" />
                                        {t("expenseForm.formula")}
                                    </span>
                                    <span className={`${styles.summaryFormula} tabular`}>
                                        {t("expenseForm.formulaValue", { amount: money(total ?? 0, props.currency), count: tp("trip.people", selected.length) })}
                                    </span>
                                </div>
                                <div className={styles.summaryRow}>
                                    <span>
                                        <span className={styles.summaryEyebrow}>{t("expenseForm.fairShare")}</span>
                                        <span className={styles.summaryCaption}>{t("expenseForm.eachShare")}</span>
                                    </span>
                                    <span className={`${styles.summaryValue} tabular`}>{money(equalParts.at(-1) ?? 0, props.currency)}</span>
                                </div>
                                {remainder ? (
                                    <p className={styles.summaryNote}>
                                        {t("expenseForm.rounding", { amount: money(1, props.currency), count: remainder })}
                                    </p>
                                ) : null}
                            </>
                        ) : (
                            <div className={styles.summaryRow}>
                                <span>
                                    <span className={styles.summaryEyebrow}>{t("expenseForm.exact")}</span>
                                    <span className={styles.summaryCaption}>
                                        {exactDelta === 0 ? t("expenseForm.balanced") : exactDelta > 0 ? t("expenseForm.leftToAssign") : t("expenseForm.overBy")}
                                    </span>
                                </span>
                                <span className={`${styles.summaryValue} tabular`} data-state={exactDelta === 0 ? "ok" : "off"}>
                                    {exactDelta === 0 ? <Check size={30} strokeWidth={3} aria-label={t("expenseForm.balanced")} /> : money(Math.abs(exactDelta), props.currency)}
                                </span>
                            </div>
                        )}
                    </section>

                    {state.status === "error" ? (
                        <p className={styles.error} role="alert">
                            {t(state.error)}
                        </p>
                    ) : null}

                    <SubmitButton size="lg" block icon={isEdit ? <Check /> : <Plus />}>
                        {isEdit ? t("expenseForm.submitEdit") : t("expenseForm.submitNew")}
                    </SubmitButton>
                </div>
            </form>

            {props.deleteAction ? (
                <form action={props.deleteAction} className={styles.deleteForm}>
                    <ConfirmSubmitButton variant="danger" icon={<Trash2 />} confirmLabel={t("expenseForm.confirmDelete")}>
                        {t("expenseForm.delete")}
                    </ConfirmSubmitButton>
                </form>
            ) : null}
        </div>
    );
}
