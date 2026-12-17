import { Languages, Monitor, Moon, Sun, Trash2 } from "lucide-react";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { PageHeading } from "@/components/shell/PageHeading";
import { MemberManager } from "@/components/trip/MemberManager";
import { TripForm } from "@/components/trip/TripForm";
import { Avatar } from "@/components/ui/primitives";
import { ConfirmSubmitButton } from "@/components/ui/SubmitButton";
import type { FormState } from "@/lib/actions/form-state";
import { setLocale, setTheme } from "@/lib/actions/preferences";
import { addMember, deleteTrip, removeMember, setViewer, updateTrip } from "@/lib/actions/trips";
import { getTripContext } from "@/lib/data/trip-context";
import { toInputValue } from "@/lib/domain/money";
import { LOCALES } from "@/lib/i18n/dictionaries";
import { getI18n } from "@/lib/i18n/server";
import { getThemePreference, type ThemePreference } from "@/lib/preferences";
import styles from "./settings.module.scss";

/**
 * Page metadata.
 * @returns Metadata.
 */
export async function generateMetadata(): Promise<Metadata> {
    const { t } = await getI18n();

    return { title: t("settings.title") };
}

/**
 * Native names for the language switcher (never translated).
 */
const LANGUAGE_NAMES: Record<(typeof LOCALES)[number], string> = { en: "English", es: "Español" };

/**
 * Trip settings: viewer, details, people, appearance, danger zone.
 * @param props - Route props.
 * @param props.params - Route params.
 * @returns The page.
 */
export default async function SettingsPage(props: { params: Promise<{ tripId: string }> }): Promise<ReactNode> {
    const { tripId } = await props.params;
    const [context, i18n, theme] = await Promise.all([getTripContext(tripId), getI18n(), getThemePreference()]);
    const { t } = i18n;
    const { trip } = context;
    const removeActions: Record<string, (state: FormState) => Promise<FormState>> = Object.fromEntries(
        context.members.map(function bindRemove(member) {
            return [member.id, removeMember.bind(null, tripId, member.id)];
        }),
    );
    const themes: Array<{ value: ThemePreference; label: string; icon: ReactNode }> = [
        { value: "system", label: t("settings.themeSystem"), icon: <Monitor size={18} aria-hidden="true" /> },
        { value: "light", label: t("settings.themeLight"), icon: <Sun size={18} aria-hidden="true" /> },
        { value: "dark", label: t("settings.themeDark"), icon: <Moon size={18} aria-hidden="true" /> },
    ];

    return (
        <>
            <PageHeading title={t("settings.title")} />

            <div className={styles.layout}>
                <section className={styles.card} aria-labelledby="viewer-title">
                    <h2 id="viewer-title" className={styles.title}>
                        {t("settings.viewer")}
                    </h2>
                    <p className={styles.hint}>{t("settings.viewerHint")}</p>
                    <form action={setViewer.bind(null, tripId)} className={styles.viewers}>
                        {context.members.map(function renderViewer(member) {
                            const active = member.id === context.viewer?.id;

                            return (
                                <button key={member.id} type="submit" name="memberId" value={member.id} className={styles.viewer} aria-pressed={active}>
                                    <Avatar name={member.name} tone={member.tone} size={36} />
                                    {member.name}
                                </button>
                            );
                        })}
                    </form>
                </section>

                <section className={styles.card} aria-labelledby="people-title">
                    <h2 id="people-title" className={styles.title}>
                        {t("settings.people")}
                    </h2>
                    <MemberManager
                        members={context.members}
                        viewerId={context.viewer?.id ?? null}
                        addAction={addMember.bind(null, tripId)}
                        removeActions={removeActions}
                    />
                </section>

                <section className={styles.wide} aria-labelledby="details-title">
                    <h2 id="details-title" className={`${styles.title} ${styles.sectionTitle}`}>
                        {t("settings.details")}
                    </h2>
                    <TripForm
                        mode="edit"
                        action={updateTrip.bind(null, tripId)}
                        currencyLocked={context.expenses.length > 0}
                        initial={{
                            name: trip.name,
                            emoji: trip.emoji,
                            cover: trip.cover,
                            currency: trip.currency,
                            startDate: trip.startDate ?? "",
                            endDate: trip.endDate ?? "",
                            budget: trip.budget ? toInputValue(trip.budget, trip.currency) : "",
                        }}
                    />
                </section>

                <section className={styles.card} aria-labelledby="appearance-title">
                    <h2 id="appearance-title" className={styles.title}>
                        {t("settings.appearance")}
                    </h2>
                    <div className={styles.prefGroup}>
                        <span className="field-label">{t("settings.theme")}</span>
                        <form action={setTheme} className={styles.segmented}>
                            {themes.map(function renderTheme(option) {
                                return (
                                    <button key={option.value} type="submit" name="theme" value={option.value} aria-pressed={theme === option.value}>
                                        {option.icon}
                                        {option.label}
                                    </button>
                                );
                            })}
                        </form>
                    </div>
                    <div className={styles.prefGroup}>
                        <span className="field-label">
                            <Languages size={14} aria-hidden="true" /> {t("settings.language")}
                        </span>
                        <form action={setLocale} className={styles.segmented}>
                            {LOCALES.map(function renderLocale(locale) {
                                return (
                                    <button key={locale} type="submit" name="locale" value={locale} aria-pressed={i18n.locale === locale} lang={locale}>
                                        {LANGUAGE_NAMES[locale]}
                                    </button>
                                );
                            })}
                        </form>
                    </div>
                </section>

                <section className={`${styles.card} ${styles.danger}`} aria-labelledby="danger-title">
                    <h2 id="danger-title" className={styles.title}>
                        {t("settings.danger")}
                    </h2>
                    <p className={styles.hint}>{t("settings.dangerBody")}</p>
                    <form action={deleteTrip.bind(null, tripId)}>
                        <ConfirmSubmitButton variant="danger" icon={<Trash2 />} confirmLabel={t("settings.confirmDelete")}>
                            {t("settings.deleteTrip")}
                        </ConfirmSubmitButton>
                    </form>
                </section>
            </div>
        </>
    );
}
