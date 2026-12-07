import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import * as Popover from "@radix-ui/react-popover";
import * as Dialog from "@radix-ui/react-dialog";
import {
  IconChevronDown,
  IconCloud,
  IconLoader2,
  IconX,
} from "@tabler/icons-react";
import { useLanguage } from "../../hooks/useLanguage";
import { useAbyssAuth } from "../../hooks/useAbyssAuth";
import { useKeymapSharing } from "../../hooks/useKeymapSharing";
import { KeymapSharingPreview } from "./KeymapSharingPreview";
import { KeymapApplyResultModal } from "./KeymapApplyResultModal";
import { ResponsiveButton } from "../ResponsiveButton";

const mobileQuery = "(max-width: 639px)";
function subscribeToMobile(onChange: () => void) {
  const media = window.matchMedia(mobileQuery);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}
function isMobileViewport() {
  return window.matchMedia(mobileQuery).matches;
}

export function KeymapSharingMenu({
  disabled,
  onApplied,
  beforeRead,
  keyboardRevision,
}: {
  disabled?: boolean;
  onApplied: () => Promise<unknown>;
  beforeRead?: () => Promise<void>;
  keyboardRevision?: string;
}) {
  const { t } = useLanguage();
  const auth = useAbyssAuth();
  const sharing = useKeymapSharing(
    auth.isAuthenticated,
    onApplied,
    auth.logout,
    beforeRead,
    auth.user?.username,
    keyboardRevision,
  );
  const [open, setOpen] = useState(false);
  const mobile = useSyncExternalStore(
    subscribeToMobile,
    isMobileViewport,
    () => false,
  );
  const MenuRoot = mobile ? Dialog.Root : Popover.Root;
  const MenuTrigger = mobile ? Dialog.Trigger : Popover.Trigger;
  const MenuPortal = mobile ? Dialog.Portal : Popover.Portal;
  const MenuContent = mobile ? Dialog.Content : Popover.Content;
  const file = useRef<HTMLInputElement>(null);
  const busy = sharing.busy || Boolean(disabled);
  const review = sharing.review;
  const error = sharing.error ?? auth.error;
  const refreshOnOpen = useEffectEvent(() => {
    void sharing.refresh(false);
  });
  useEffect(() => {
    if (open && auth.isAuthenticated) refreshOnOpen();
  }, [open, auth.isAuthenticated]);

  return (
    <>
      <MenuRoot
        open={open}
        onOpenChange={(value) => {
          setOpen(value);
        }}
      >
        <MenuTrigger asChild>
          <ResponsiveButton
            label={t("Save/share keymap")}
            title={t("Save/share keymap")}
            className="btn-ghost border border-[var(--color-border)] text-sm flex items-center gap-1.5"
            disabled={disabled}
            trailingIcon={<IconChevronDown size={12} />}
          >
            <IconCloud size={16} />
          </ResponsiveButton>
        </MenuTrigger>
        {mobile && (
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm" />
          </Dialog.Portal>
        )}
        <MenuPortal>
          <MenuContent
            {...(!mobile
              ? { align: "end" as const, sideOffset: 8 }
              : { "aria-describedby": undefined })}
            className={
              mobile
                ? "keymap-sharing-menu fixed z-50 top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 glass-card w-[calc(100%-2rem)] max-w-sm max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain p-3 space-y-3 shadow-xl text-[var(--color-text)] break-words"
                : "keymap-sharing-menu z-40 glass-card w-[min(25rem,calc(100vw-1rem))] max-h-[min(38rem,var(--radix-popover-content-available-height))] overflow-y-auto p-3 space-y-3 shadow-xl text-[var(--color-text)]"
            }
            aria-label={t("Save/share keymap")}
          >
            {mobile && (
              <div className="flex items-center justify-between gap-2">
                <Dialog.Title className="text-base font-medium">
                  {t("Save/share keymap")}
                </Dialog.Title>
                <Dialog.Close
                  className="btn-ghost min-w-11 min-h-11 shrink-0 flex items-center justify-center"
                  aria-label={t("Close")}
                >
                  <IconX size={20} />
                </Dialog.Close>
              </div>
            )}
            <div className="border-t border-[var(--color-border)] pt-2 space-y-1">
              <button
                className="btn-ghost block w-full text-left text-sm"
                disabled={busy}
                onClick={() => void sharing.saveFile()}
              >
                {t("Save to file")}
              </button>
              <button
                className="btn-ghost block w-full text-left text-sm"
                disabled={busy}
                onClick={() => file.current?.click()}
              >
                {t("Apply from file")}
              </button>
            </div>
            {sharing.busy && (
              <p role="status" className="text-xs flex items-center gap-2">
                <IconLoader2
                  size={14}
                  className="animate-spin shrink-0"
                  aria-hidden="true"
                />
                {t(sharing.checking ? "Checking differences..." : "Loading...")}
              </p>
            )}
            {sharing.message && (
              <p role="status" className="text-xs text-[var(--color-success)]">
                {t(sharing.message)}
              </p>
            )}
            {error && !review && (
              <p role="alert" className="text-xs text-[var(--color-danger)]">
                {t(error)}
              </p>
            )}
          </MenuContent>
        </MenuPortal>
      </MenuRoot>
      <input
        ref={file}
        type="file"
        accept=".json,application/json"
        className="hidden"
        aria-label={t("Apply from file")}
        onChange={(event) => {
          const selected = event.target.files?.[0];
          event.target.value = "";
          if (!selected) return;
          if (selected.size > 5 * 1024 * 1024) {
            sharing.fileError("The keymap file is too large (maximum 5 MB).");
            return;
          }
          void selected
            .text()
            .then((text) => {
              const data: unknown = JSON.parse(text);
              return sharing.prepare("apply", undefined, data);
            })
            .catch(() =>
              sharing.fileError("This file is not a valid KeyboardHub keymap."),
            );
        }}
      />
      {review && (
        <KeymapSharingPreview
          review={review}
          busy={busy}
          error={error}
          canSave={
            auth.isAuthenticated &&
            sharing.keymaps.some((item) => item.id === review.record?.id)
          }
          onClose={() => sharing.setReview(null)}
          onDirectionChange={sharing.selectDirection}
          onSelectionChange={sharing.selectParts}
          onConfirm={sharing.confirm}
        />
      )}
      {sharing.applyResult && (
        <KeymapApplyResultModal
          result={sharing.applyResult}
          onClose={() => sharing.setApplyResult(null)}
        />
      )}
    </>
  );
}
