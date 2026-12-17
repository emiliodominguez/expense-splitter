"use client";

import { Check, Share2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n/client";
import { Button } from "@/components/ui/Button";

/**
 * Props for {@link ShareButton}.
 */
interface ShareButtonProps {
    /** Share sheet title. */
    title: string;
    /** Share sheet body text. */
    text: string;
    /** Path to share (resolved against the current origin). */
    path: string;
}

/**
 * Opens the native share sheet when available; otherwise copies the link.
 * @param props - Button props.
 * @returns The button.
 */
export function ShareButton(props: ShareButtonProps): ReactNode {
    const { t } = useI18n();
    const [copied, setCopied] = useState(false);

    /**
     * Shares or copies the trip link.
     */
    async function handleShare(): Promise<void> {
        const url = new URL(props.path, window.location.origin).toString();

        if (navigator.share) {
            try {
                await navigator.share({ title: props.title, text: props.text, url });
                return;
            } catch (error) {
                if (error instanceof DOMException && error.name === "AbortError") return;
            }
        }

        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(function reset() {
            setCopied(false);
        }, 2000);
    }

    return (
        <Button size="lg" block icon={copied ? <Check /> : <Share2 />} onClick={handleShare} aria-live="polite">
            {copied ? t("wrap.copied") : t("wrap.share")}
        </Button>
    );
}
