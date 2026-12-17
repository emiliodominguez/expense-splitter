"use client";

import { Check, Plus, X } from "lucide-react";
import { useActionState, useId, useState, type ChangeEvent, type ReactNode } from "react";
import { IDLE, type FormState } from "@/lib/actions/form-state";
import { COVER_THEMES, TRIP_EMOJI, type CoverTheme } from "@/lib/domain/appearance";
import { SUPPORTED_CURRENCIES } from "@/lib/domain/money";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/Button";
import { SubmitButton } from "@/components/ui/SubmitButton";
import styles from "./TripForm.module.scss";

/**
 * Editable trip values (strings for inputs).
 */
export interface TripFormValues {
    name: string;
    emoji: string;
    cover: CoverTheme;
    currency: string;
    startDate: string;
    endDate: string;
    budget: string;
}

/**
 * Props for {@link TripForm}.
 */
interface TripFormProps {
    /** `create` also collects members and redirects; `edit` updates in place. */
    mode: "create" | "edit";
    /** Bound server action. */
    action: (state: FormState, formData: FormData) => Promise<FormState>;
    /** Initial values. */
    initial: TripFormValues;
    /** Disable the currency picker (expenses exist). */
    currencyLocked?: boolean;
}

/**
 * Trip details form used for creating and editing trips.
 * @param props - Form props.
 * @returns The form.
 */
export function TripForm(props: TripFormProps): ReactNode {
    const { t } = useI18n();
    const formId = useId();
    const [state, formAction] = useActionState(props.action, IDLE);
    const [values, setValues] = useState<TripFormValues>(props.initial);
    const [people, setPeople] = useState<string[]>(["", ""]);
    const fieldErrors = state.status === "error" ? (state.fields ?? {}) : {};
    const currencies = (SUPPORTED_CURRENCIES as readonly string[]).includes(values.currency) ? SUPPORTED_CURRENCIES : [values.currency, ...SUPPORTED_CURRENCIES];

    /**
     * Updates a field from an input's `name`.
     * @param event - Change event.
     */
    function handleChange(event: ChangeEvent<HTMLInputElement | HTMLSelectElement>): void {
        const { name, value } = event.currentTarget;

        setValues(function merge(previous) {
            return { ...previous, [name]: value };
        });
    }

    /**
     * Updates one person input.
     * @param event - Change event.
     */
    function handlePerson(event: ChangeEvent<HTMLInputElement>): void {
        const index = Number(event.currentTarget.dataset.index);
        const value = event.currentTarget.value;

        setPeople(function replace(previous) {
            return previous.map(function update(name, position) {
                return position === index ? value : name;
            });
        });
    }

    /**
     * Appends an empty person input.
     */
    function addPerson(): void {
        setPeople(function append(previous) {
            return [...previous, ""];
        });
    }

    /**
     * Removes a person input by index.
     * @param index - Position to remove.
     */
    function removePerson(index: number): void {
        setPeople(function remove(previous) {
            return previous.filter(function keep(_, position) {
                return position !== index;
            });
        });
    }

    return (
        <form action={formAction} className={styles.form} noValidate>
            <div className={styles.columns}>
                <section className={styles.card}>
                    <h2 className={styles.cardTitle}>{t("newTrip.details")}</h2>

                    <div className="field">
                        <label className="field-label" htmlFor={`${formId}-name`}>
                            {t("newTrip.name")}
                        </label>
                        <input
                            id={`${formId}-name`}
                            name="name"
                            className="input"
                            placeholder={t("newTrip.namePlaceholder")}
                            value={values.name}
                            onChange={handleChange}
                            maxLength={60}
                            aria-invalid={fieldErrors.name ? true : undefined}
                            autoFocus={props.mode === "create"}
                            required
                        />
                        {fieldErrors.name ? <p className="field-error">{t(fieldErrors.name)}</p> : null}
                    </div>

                    <div className={styles.row}>
                        <div className="field">
                            <label className="field-label" htmlFor={`${formId}-start`}>
                                {t("field.startDate")}
                            </label>
                            <input id={`${formId}-start`} type="date" name="startDate" className="input" value={values.startDate} onChange={handleChange} />
                        </div>
                        <div className="field">
                            <label className="field-label" htmlFor={`${formId}-end`}>
                                {t("field.endDate")}
                            </label>
                            <input
                                id={`${formId}-end`}
                                type="date"
                                name="endDate"
                                className="input"
                                value={values.endDate}
                                min={values.startDate || undefined}
                                onChange={handleChange}
                                aria-invalid={fieldErrors.endDate ? true : undefined}
                            />
                        </div>
                    </div>
                    {fieldErrors.endDate ? <p className="field-error">{t(fieldErrors.endDate)}</p> : null}

                    <div className={styles.row}>
                        <div className="field">
                            <label className="field-label" htmlFor={`${formId}-currency`}>
                                {t("field.currency")}
                            </label>
                            <select
                                id={`${formId}-currency`}
                                name="currency"
                                className="input"
                                value={values.currency}
                                onChange={handleChange}
                                disabled={props.currencyLocked}
                                aria-describedby={props.currencyLocked ? `${formId}-currency-hint` : undefined}
                            >
                                {currencies.map(function renderCurrency(code) {
                                    return (
                                        <option key={code} value={code}>
                                            {code}
                                        </option>
                                    );
                                })}
                            </select>
                            {props.currencyLocked ? (
                                <>
                                    <input type="hidden" name="currency" value={values.currency} />
                                    <p id={`${formId}-currency-hint`} className="field-hint">
                                        {t("settings.currencyLocked")}
                                    </p>
                                </>
                            ) : null}
                        </div>
                        <div className="field">
                            <label className="field-label" htmlFor={`${formId}-budget`}>
                                {t("field.budget")} <span className="field-hint">· {t("common.optional")}</span>
                            </label>
                            <input
                                id={`${formId}-budget`}
                                name="budget"
                                className="input"
                                inputMode="decimal"
                                placeholder="3000"
                                value={values.budget}
                                onChange={handleChange}
                                aria-invalid={fieldErrors.budget ? true : undefined}
                            />
                        </div>
                    </div>
                </section>

                <section className={styles.card}>
                    <h2 className={styles.cardTitle}>{t("newTrip.look")}</h2>

                    <fieldset className={styles.fieldset}>
                        <legend className="field-label">{t("field.emoji")}</legend>
                        <div className={styles.emojiGrid}>
                            {TRIP_EMOJI.map(function renderEmoji(emoji) {
                                return (
                                    <label key={emoji} className={styles.emoji}>
                                        <input type="radio" name="emoji" value={emoji} checked={values.emoji === emoji} onChange={handleChange} />
                                        <span aria-hidden="true">{emoji}</span>
                                        <span className="visually-hidden">{emoji}</span>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>

                    <fieldset className={styles.fieldset}>
                        <legend className="field-label">{t("field.cover")}</legend>
                        <div className={styles.covers}>
                            {COVER_THEMES.map(function renderCover(cover) {
                                return (
                                    <label key={cover} className={styles.cover} data-cover={cover}>
                                        <input type="radio" name="cover" value={cover} checked={values.cover === cover} onChange={handleChange} />
                                        <span className={styles.coverSwatch} aria-hidden="true">
                                            <Check size={18} strokeWidth={3} />
                                        </span>
                                        <span className="visually-hidden">{cover}</span>
                                    </label>
                                );
                            })}
                        </div>
                    </fieldset>

                    <div className={styles.preview} data-cover={values.cover} aria-hidden="true">
                        <span>{values.emoji}</span>
                        <strong>{values.name || t("newTrip.namePlaceholder")}</strong>
                    </div>
                </section>

                {props.mode === "create" ? (
                    <section className={`${styles.card} ${styles.peopleCard}`}>
                        <h2 className={styles.cardTitle}>{t("newTrip.people")}</h2>
                        <ul className={styles.people}>
                            {people.map(function renderPerson(name, index) {
                                return (
                                    <li key={index} className={styles.person}>
                                        <label className="visually-hidden" htmlFor={`${formId}-person-${index}`}>
                                            {index === 0 ? t("newTrip.youPlaceholder") : t("newTrip.friendPlaceholder")}
                                        </label>
                                        <input
                                            id={`${formId}-person-${index}`}
                                            name="member"
                                            data-index={index}
                                            className="input"
                                            placeholder={index === 0 ? t("newTrip.youPlaceholder") : t("newTrip.friendPlaceholder")}
                                            value={name}
                                            onChange={handlePerson}
                                            maxLength={60}
                                            autoComplete={index === 0 ? "given-name" : "off"}
                                        />
                                        {index === 0 ? (
                                            <span className={styles.youTag}>{t("common.you")}</span>
                                        ) : (
                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                iconOnly
                                                icon={<X />}
                                                onClick={function remove() {
                                                    removePerson(index);
                                                }}
                                            >
                                                {t("newTrip.removeFriend")}
                                            </Button>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                        <Button variant="secondary" size="sm" icon={<Plus />} onClick={addPerson}>
                            {t("newTrip.addFriend")}
                        </Button>
                        {fieldErrors.member ? <p className="field-error">{t(fieldErrors.member)}</p> : null}
                    </section>
                ) : null}
            </div>

            <div className={styles.footer}>
                {state.status === "error" && !Object.keys(fieldErrors).length ? (
                    <p className={styles.error} role="alert">
                        {t(state.error)}
                    </p>
                ) : null}
                {state.status === "success" ? (
                    <p className={styles.success} role="status">
                        <Check size={16} aria-hidden="true" /> {t("common.saved")}
                    </p>
                ) : null}
                <SubmitButton size="lg" icon={props.mode === "create" ? <Plus /> : <Check />} className={styles.submit}>
                    {props.mode === "create" ? t("newTrip.create") : t("common.save")}
                </SubmitButton>
            </div>
        </form>
    );
}
