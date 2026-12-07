import {
  IconBrandX,
  IconInfoCircle,
} from "@tabler/icons-react";

import { useLanguage } from "../hooks/useLanguage";
const xShareContents = {
  title: encodeURIComponent("Keypad_Duo Studio for keypad-duo & ZMK Keyboards"),
  link: encodeURIComponent("https://studio.dya.cormoran.works"),
  tags: "dya_studio,dy_kbd",
};
const xShareUrl = `https://twitter.com/intent/tweet?text=${xShareContents.title}&url=${xShareContents.link}&hashtags=${xShareContents.tags}`;


export function HomePage() {
  const { language, t } = useLanguage();

  return (
    <div className="app-page p-4 sm:p-6 h-full">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="page-header flex flex-col tablet:flex-row tablet:items-center gap-3 mb-6">
          <div className="flex items-center gap-3 flex-1">
            <div className="flex-1">
              <h1 className="text-xl font-medium text-[var(--color-text)] text-center tablet:text-left">
                {t("Welcome to Keypad_Duo Studio")}
              </h1>
              <p className="page-header-description text-sm text-[var(--color-text-muted)] mt-1">
                {language === "ja" ? (
                  <>
                    Keypad_Duo Studio は{" "}
                    <a
                      href="https://x.com/cormoran707"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline text-[var(--color-electric)] hover:text-[var(--color-neon)] transition-colors mx-1"
                    >
                      cormoran707
                    </a>{" "}
                    の DYA Studio をもとにした、keypad-duo 向けの{" "}
                    <a
                      href="https://zmk.studio/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline text-[var(--color-electric)] hover:text-[var(--color-neon)] transition-colors mx-1"
                    >
                      ZMK Studio
                    </a>{" "}
                    です
                  </>
                ) : (
                  <>
                    Keypad_Duo Studio is a{" "}
                    <a
                      href="https://zmk.studio/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline text-[var(--color-electric)] hover:text-[var(--color-neon)] transition-colors mx-1"
                    >
                      ZMK Studio
                    </a>{" "}
                    for the keypad-duo, based on DYA Studio by{" "}
                    <a
                      href="https://x.com/cormoran707"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline text-[var(--color-electric)] hover:text-[var(--color-neon)] transition-colors mx-1"
                    >
                      cormoran707
                    </a>
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="ml-auto">
            <a
              href={xShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center px-3 py-1 rounded bg-[var(--color-electric)] text-white hover:bg-[var(--color-neon)] transition-colors text-xs font-semibold"
              aria-label={t("Share on X")}
            >
              {t("Share on X")} <IconBrandX size={16} className="ml-1" />
            </a>
          </div>
        </div>
        <div className="mb-4 text-xs text-[var(--color-text-muted)] flex items-center gap-1">
          <IconInfoCircle size={14} /> {t("DYA is pronounced dai-a.")}
        </div>
        <div className="mb-4 text-xs text-[var(--color-text-muted)] flex items-center gap-1">
          <IconInfoCircle size={14} />{" "}
          {t("cormoran is pronounced cormoran [kˈɔɚm(ə)rən].")}
        </div>

        {/* Guide */}
        <div className="glass-card p-6 mb-6">
          <h2 className="text-sm font-medium text-[var(--color-text-secondary)] mb-4">
            {t("Features - What you can do with Keypad_Duo Studio")}
          </h2>
          <div className="text-sm text-[var(--color-text-muted)] space-y-4">
            <ul className="list-disc list-outside space-y-2 pl-5">
              <li>
                {t(
                  "You can customize keymaps with a slightly easier UI, equivalent to ZMK Studio.",
                )}
              </li>
              <li>
                {t(
                  "You can configure trackball sensitivity, auto layer switching and various input processor settings.",
                )}
              </li>
              <li>
                {t(
                  "You can inspect device diagnostics and generate a troubleshooting report to share when asking for support.",
                )}
              </li>
              <li>
                {t("You can name BLE connection targets and unpair them.")}
              </li>
              <li>
                {t(
                  "You can change various settings such as the time to enter sleep mode.",
                )}
              </li>
            </ul>
          </div>
        </div>


      </div>
    </div>
  );
}
