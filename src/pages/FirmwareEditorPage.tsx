import { useCallback, useEffect, useState } from "react";
import {
  IconArrowLeft,
  IconDownload,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconUsb,
} from "@tabler/icons-react";
import DyaLogo from "../assets/dya.svg?react";
import { useLanguage } from "../hooks/useLanguage";
import { LanguageToggle } from "../components/LanguageToggle";
import {
  BUILD_POLL_INTERVAL_MS,
  BUILD_POLL_TIMEOUT_MS,
  CONFIG_REPO_FULL_NAME,
  CONFIG_REPO_URL,
  KEYMAP_FILE_PATH,
} from "../lib/firmwareEditor/config";
import {
  commitKeymapFile,
  downloadFirmwareArtifact,
  fetchKeymapFile,
  getWorkflowRun,
  listWorkflowRuns,
  loadStoredToken,
  storeToken,
  type FirmwareFiles,
  type WorkflowRun,
} from "../lib/firmwareEditor/github";
import {
  downloadUf2,
  isFlashSupported,
  writeUf2ToBootloaderDrive,
} from "../lib/firmwareEditor/flash";
import {
  parseKeymapFile,
  serializeKeymapFile,
  validateDefinitions,
  type BehaviorDefinition,
  type ComboDefinition,
  type MacroDefinition,
  type ParsedKeymap,
  type TapDanceDefinition,
  type ValidationError,
  type ValidationErrorCode,
} from "../lib/firmwareEditor/keymapFile";

/** Route path for the standalone firmware editor page. */
export const FIRMWARE_EDITOR_PATH = "/firmware-editor";

const VALIDATION_MESSAGES: Record<ValidationErrorCode, string> = {
  "invalid-name":
    "Names may contain only letters, digits and underscores, and must not start with a digit.",
  "duplicate-name": "Definition names must be unique.",
  "empty-steps": "Enter at least one keycode.",
  "invalid-keycode": "Keycodes look like A or LS(A).",
  "too-few-positions": "Select at least two key positions for a combo.",
  "invalid-position": "A key position is out of range.",
  "invalid-number": "Timing values must be non-negative whole numbers.",
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseTokens(text: string): string[] {
  return text
    .split(/[,\s]+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

/* ------------------------------------------------------------------ */
/* Small form components                                               */
/* ------------------------------------------------------------------ */

function TextField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block">
      <span className="block text-xs text-[var(--color-text-muted)] mb-1">
        {label}
      </span>
      <input
        className="input-field w-full"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  return (
    <label className="block">
      <span className="block text-xs text-[var(--color-text-muted)] mb-1">
        {label}
      </span>
      <input
        className="input-field w-full"
        inputMode="numeric"
        value={value === null ? "" : String(value)}
        onChange={(event) => {
          const text = event.target.value.trim();
          onChange(text === "" ? null : Number(text));
        }}
      />
    </label>
  );
}

function TokenListField({
  label,
  tokens,
  onTokens,
  placeholder,
}: {
  label: string;
  tokens: string[];
  onTokens: (tokens: string[]) => void;
  placeholder?: string;
}) {
  const [text, setText] = useState(tokens.join(", "));
  return (
    <label className="block">
      <span className="block text-xs text-[var(--color-text-muted)] mb-1">
        {label}
      </span>
      <input
        className="input-field w-full font-mono"
        value={text}
        placeholder={placeholder}
        onChange={(event) => {
          setText(event.target.value);
          onTokens(parseTokens(event.target.value));
        }}
      />
    </label>
  );
}

function DeleteButton({
  onDelete,
  label,
}: {
  onDelete: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onDelete}
      aria-label={label}
      title={label}
      className="btn-ghost border border-[var(--color-border)] px-2 py-1.5 text-sm text-[var(--color-text-muted)] hover:text-red-400"
    >
      <IconTrash size={16} />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Definition editors                                                  */
/* ------------------------------------------------------------------ */

function MacroEditor({
  def,
  onChange,
  onDelete,
}: {
  def: MacroDefinition;
  onChange: (patch: Partial<MacroDefinition>) => void;
  onDelete: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="rounded-lg border border-[var(--color-border)] p-4 mb-3">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex-1">
          <TextField
            label={t("Name")}
            value={def.name}
            onChange={(name) => onChange({ name })}
          />
        </div>
        <DeleteButton onDelete={onDelete} label={t("Delete")} />
      </div>
      <TokenListField
        label={t("Steps (comma-separated keycodes)")}
        tokens={def.steps}
        onTokens={(steps) => onChange({ steps })}
        placeholder="T, E, S, T"
      />
      <div className="grid grid-cols-2 gap-3 mt-3">
        <NumberField
          label="wait-ms"
          value={def.waitMs}
          onChange={(waitMs) => onChange({ waitMs })}
        />
        <NumberField
          label="tap-ms"
          value={def.tapMs}
          onChange={(tapMs) => onChange({ tapMs })}
        />
      </div>
    </div>
  );
}

function TapDanceEditor({
  def,
  onChange,
  onDelete,
}: {
  def: TapDanceDefinition;
  onChange: (patch: Partial<TapDanceDefinition>) => void;
  onDelete: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div className="rounded-lg border border-[var(--color-border)] p-4 mb-3">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex-1">
          <TextField
            label={t("Name")}
            value={def.name}
            onChange={(name) => onChange({ name })}
          />
        </div>
        <DeleteButton onDelete={onDelete} label={t("Delete")} />
      </div>
      <TokenListField
        label={t("Bindings by tap count (comma-separated keycodes)")}
        tokens={def.bindings}
        onTokens={(bindings) => onChange({ bindings })}
        placeholder="N1, N2"
      />
      <div className="grid grid-cols-2 gap-3 mt-3">
        <NumberField
          label="tapping-term-ms"
          value={def.tappingTermMs}
          onChange={(tappingTermMs) => onChange({ tappingTermMs })}
        />
      </div>
    </div>
  );
}

const GRID_ROWS: [number, number][] = [
  [0, 12],
  [12, 24],
  [24, 36],
  [36, 50],
];

function ComboEditor({
  def,
  labels,
  onChange,
  onDelete,
}: {
  def: ComboDefinition;
  labels: string[];
  onChange: (patch: Partial<ComboDefinition>) => void;
  onDelete: () => void;
}) {
  const { t } = useLanguage();
  const togglePosition = (position: number) => {
    const next = def.keyPositions.includes(position)
      ? def.keyPositions.filter((pos) => pos !== position)
      : [...def.keyPositions, position].sort((a, b) => a - b);
    onChange({ keyPositions: next });
  };
  return (
    <div className="rounded-lg border border-[var(--color-border)] p-4 mb-3">
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex-1">
          <TextField
            label={t("Name")}
            value={def.name}
            onChange={(name) => onChange({ name })}
          />
        </div>
        <DeleteButton onDelete={onDelete} label={t("Delete")} />
      </div>
      <span className="block text-xs text-[var(--color-text-muted)] mb-1">
        {t("Key positions")}
      </span>
      <div className="flex flex-col gap-1 mb-3 overflow-x-auto">
        {GRID_ROWS.map(([from, to]) => (
          <div key={from} className="flex gap-1">
            {labels.slice(from, to).map((label, offset) => {
              const position = from + offset;
              const selected = def.keyPositions.includes(position);
              return (
                <button
                  key={position}
                  type="button"
                  onClick={() => togglePosition(position)}
                  aria-pressed={selected}
                  title={`${position}: ${label}`}
                  className={`min-w-9 px-1 py-1.5 rounded border text-[11px] font-mono transition-colors ${
                    selected
                      ? "border-[var(--color-electric)] bg-[var(--color-electric)]/20 text-[var(--color-text)]"
                      : "border-[var(--color-border)] text-[var(--color-text-muted)] hover:text-[var(--color-text)]"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <TextField
          label={t("Result keycode")}
          value={def.binding}
          onChange={(binding) => onChange({ binding })}
          placeholder="ESC"
        />
        <NumberField
          label="timeout-ms"
          value={def.timeoutMs}
          onChange={(timeoutMs) => onChange({ timeoutMs })}
        />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                                */
/* ------------------------------------------------------------------ */

type LoadState = "idle" | "loading" | "ready" | "error";
type BuildState =
  | "idle"
  | "committing"
  | "waiting-run"
  | "running"
  | "downloading"
  | "done"
  | "failed";
type FlashState = "idle" | "writing" | "done" | "error";

interface SideFlash {
  state: FlashState;
  message: string | null;
}

const IDLE_FLASH: SideFlash = { state: "idle", message: null };

export function FirmwareEditorPage({ onBack }: { onBack: () => void }) {
  const { t } = useLanguage();

  const [token, setToken] = useState<string>(() => loadStoredToken());
  const [tokenInput, setTokenInput] = useState<string>(() => loadStoredToken());

  const [loadState, setLoadState] = useState<LoadState>("idle");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedKeymap | null>(null);
  const [fileSha, setFileSha] = useState<string>("");
  const [behaviors, setBehaviors] = useState<BehaviorDefinition[]>([]);
  const [combos, setCombos] = useState<ComboDefinition[]>([]);
  const [generation, setGeneration] = useState(0);

  const [validationErrors, setValidationErrors] = useState<ValidationError[]>(
    [],
  );
  const [buildState, setBuildState] = useState<BuildState>("idle");
  const [buildError, setBuildError] = useState<string | null>(null);
  const [runUrl, setRunUrl] = useState<string | null>(null);
  const [firmware, setFirmware] = useState<FirmwareFiles | null>(null);

  const [leftFlash, setLeftFlash] = useState<SideFlash>(IDLE_FLASH);
  const [rightFlash, setRightFlash] = useState<SideFlash>(IDLE_FLASH);

  const building =
    buildState === "committing" ||
    buildState === "waiting-run" ||
    buildState === "running" ||
    buildState === "downloading";

  const load = useCallback(async (tokenToUse: string) => {
    setLoadState("loading");
    setLoadError(null);
    try {
      const file = await fetchKeymapFile(tokenToUse);
      const parsedFile = parseKeymapFile(file.content);
      setParsed(parsedFile);
      setBehaviors(parsedFile.behaviors);
      setCombos(parsedFile.combos);
      setFileSha(file.sha);
      setGeneration((value) => value + 1);
      setLoadState("ready");
    } catch (error) {
      setLoadState("error");
      setLoadError(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    if (token) {
      void load(token);
    }
    // Load once on mount with the stored token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const saveToken = () => {
    const value = tokenInput.trim();
    storeToken(value);
    setToken(value);
    if (value) {
      void load(value);
    }
  };

  const clearToken = () => {
    storeToken("");
    setToken("");
    setTokenInput("");
    setParsed(null);
    setBehaviors([]);
    setCombos([]);
    setLoadState("idle");
  };

  const updateBehavior = (
    index: number,
    patch: Partial<MacroDefinition> | Partial<TapDanceDefinition>,
  ) => {
    setBehaviors((current) =>
      current.map((def, i) =>
        i === index && def.kind !== "raw"
          ? ({ ...def, ...patch, dirty: true } as BehaviorDefinition)
          : def,
      ),
    );
  };

  const removeBehavior = (index: number) => {
    setBehaviors((current) => current.filter((_, i) => i !== index));
  };

  const addMacro = () => {
    setBehaviors((current) => [
      ...current,
      {
        kind: "macro",
        name: uniqueName("new_macro", current, combos),
        waitMs: 10,
        tapMs: 10,
        steps: [],
        extraProps: [],
        rawNode: null,
        dirty: true,
      } satisfies MacroDefinition,
    ]);
  };

  const addTapDance = () => {
    setBehaviors((current) => [
      ...current,
      {
        kind: "tapdance",
        name: uniqueName("new_tap_dance", current, combos),
        tappingTermMs: 200,
        bindings: [],
        extraProps: [],
        rawNode: null,
        dirty: true,
      } satisfies TapDanceDefinition,
    ]);
  };

  const updateCombo = (index: number, patch: Partial<ComboDefinition>) => {
    setCombos((current) =>
      current.map((def, i) =>
        i === index ? { ...def, ...patch, dirty: true } : def,
      ),
    );
  };

  const removeCombo = (index: number) => {
    setCombos((current) => current.filter((_, i) => i !== index));
  };

  const addCombo = () => {
    setCombos((current) => [
      ...current,
      {
        kind: "combo",
        name: uniqueName("new_combo", behaviors, current),
        timeoutMs: 50,
        keyPositions: [],
        binding: "",
        extraProps: [],
        rawNode: null,
        dirty: true,
      } satisfies ComboDefinition,
    ]);
  };

  const startBuild = async () => {
    if (!parsed || !token) return;
    const errors = validateDefinitions(
      behaviors,
      combos,
      parsed.layer0Labels.length || 50,
    );
    setValidationErrors(errors);
    if (errors.length > 0) return;

    setBuildError(null);
    setRunUrl(null);
    setFirmware(null);
    setLeftFlash(IDLE_FLASH);
    setRightFlash(IDLE_FLASH);
    try {
      setBuildState("committing");
      const content = serializeKeymapFile(parsed, behaviors, combos);
      const { commitSha } = await commitKeymapFile(token, content, fileSha);

      setBuildState("waiting-run");
      const deadline = Date.now() + BUILD_POLL_TIMEOUT_MS;
      let run: WorkflowRun | null = null;
      while (!run && Date.now() < deadline) {
        const runs = await listWorkflowRuns(token);
        run = runs.find((entry) => entry.headSha === commitSha) ?? null;
        if (!run) await sleep(BUILD_POLL_INTERVAL_MS);
      }
      if (!run) throw new Error(t("Timed out waiting for the build to start."));
      setRunUrl(run.htmlUrl);

      setBuildState("running");
      while (run.status !== "completed" && Date.now() < deadline) {
        await sleep(BUILD_POLL_INTERVAL_MS);
        run = await getWorkflowRun(token, run.id);
      }
      if (run.status !== "completed") {
        throw new Error(t("Timed out waiting for the build to finish."));
      }
      if (run.conclusion !== "success") {
        setBuildState("failed");
        setBuildError(
          t("The build failed. Open the workflow run for details."),
        );
        return;
      }

      setBuildState("downloading");
      const files = await downloadFirmwareArtifact(token, run.id);
      setFirmware(files);
      setBuildState("done");

      // Refresh the file sha so the next build commits on top of this one.
      try {
        const latest = await fetchKeymapFile(token);
        const parsedLatest = parseKeymapFile(latest.content);
        setParsed(parsedLatest);
        setBehaviors(parsedLatest.behaviors);
        setCombos(parsedLatest.combos);
        setFileSha(latest.sha);
        setGeneration((value) => value + 1);
      } catch {
        // The built firmware is already downloaded; a stale sha only
        // means the next build asks for a reload first.
      }
    } catch (error) {
      setBuildState("failed");
      setBuildError(error instanceof Error ? error.message : String(error));
    }
  };

  const flashSide = async (side: "left" | "right") => {
    if (!firmware) return;
    const setFlash = side === "left" ? setLeftFlash : setRightFlash;
    const data = side === "left" ? firmware.left : firmware.right;
    const name = side === "left" ? firmware.leftName : firmware.rightName;
    setFlash({ state: "writing", message: null });
    try {
      const outcome = await writeUf2ToBootloaderDrive(data, name);
      if (outcome.cancelled) {
        setFlash({ state: "idle", message: t("Cancelled.") });
      } else if (outcome.closeErrorNote) {
        setFlash({
          state: "done",
          message: t(
            "Written. The drive disappeared while closing, which means the keyboard rebooted.",
          ),
        });
      } else {
        setFlash({
          state: "done",
          message: t("Written. The keyboard reboots automatically."),
        });
      }
    } catch (error) {
      const key = error instanceof Error ? error.message : "";
      const message =
        key === "info-uf2-missing"
          ? t(
              "The picked folder has no INFO_UF2.TXT. Pick the NRF52BOOT drive.",
            )
          : key === "info-uf2-mismatch"
            ? t(
                "The INFO_UF2.TXT in the picked folder does not look like a UF2 bootloader drive.",
              )
            : key;
      setFlash({ state: "error", message });
    }
  };

  const macros = behaviors.filter(
    (def): def is MacroDefinition => def.kind === "macro",
  );
  const tapDances = behaviors.filter(
    (def): def is TapDanceDefinition => def.kind === "tapdance",
  );
  const rawBehaviors = behaviors.filter((def) => def.kind === "raw");
  const flashSupported = isFlashSupported();

  return (
    <div className="fixed inset-0 z-40 overflow-auto bg-[var(--color-bg)]">
      <div className="absolute inset-0 bg-gradient-cyber opacity-20 pointer-events-none" />

      <header className="sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-surface)]/80 backdrop-blur-sm">
        <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-shrink-0">
            <DyaLogo className="w-8 h-8 [&_polygon]:fill-[var(--color-text)]" />
            <div className="flex items-center gap-2">
              <span className="text-lg font-light tracking-widest text-[var(--color-text)]">
                DYA
              </span>
              <span className="text-xs font-light tracking-wider text-[var(--color-text-muted)] uppercase pt-1">
                Studio
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={onBack}
              aria-label={t("Back")}
              className="btn-ghost border border-[var(--color-border)] flex items-center gap-2 text-sm"
            >
              <IconArrowLeft size={18} />
              <span className="hidden sm:inline">{t("Back")}</span>
            </button>
            <LanguageToggle />
          </div>
        </div>
      </header>

      <div className="relative max-w-5xl mx-auto px-6 py-10">
        <div className="mb-8">
          <h1 className="text-3xl font-light tracking-wide text-[var(--color-text)]">
            {t("Firmware Editor")}
          </h1>
          <p className="text-sm text-[var(--color-text-muted)] mt-1">
            {t(
              "Edit macro, tap dance and combo definitions, rebuild the firmware, and write it from the browser. Layer bindings are never changed.",
            )}
          </p>
        </div>

        {/* GitHub token settings */}
        <section className="glass-card p-5 mb-6">
          <h2 className="text-lg font-medium text-[var(--color-text)] mb-3">
            {t("GitHub access token")}
          </h2>
          <div className="text-sm text-[var(--color-text-secondary)] leading-relaxed space-y-1 mb-4">
            <p>
              {t(
                "A fine-grained personal access token is required. Create one on GitHub: Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token.",
              )}
            </p>
            <p>
              {t("Repository access: Only select repositories")} →{" "}
              <a
                href={CONFIG_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[var(--color-electric)] hover:underline"
              >
                {CONFIG_REPO_FULL_NAME}
              </a>
            </p>
            <p>
              {t(
                "Permissions: Contents: Read and write, Actions: Read-only. No other permissions are needed.",
              )}
            </p>
            <p>
              {t(
                "The token is stored only in this browser's local storage and is sent only to api.github.com.",
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="password"
              className="input-field flex-1 min-w-64"
              value={tokenInput}
              onChange={(event) => setTokenInput(event.target.value)}
              placeholder="github_pat_…"
              aria-label={t("GitHub access token")}
            />
            <button
              type="button"
              className="btn-electric px-4 py-2 text-sm"
              onClick={saveToken}
              disabled={tokenInput.trim() === ""}
            >
              {t("Save token")}
            </button>
            <button
              type="button"
              className="btn-ghost border border-[var(--color-border)] px-4 py-2 text-sm"
              onClick={clearToken}
              disabled={token === "" && tokenInput === ""}
            >
              {t("Clear token")}
            </button>
          </div>
        </section>

        {/* Load status */}
        {token && loadState === "loading" && (
          <p className="text-sm text-[var(--color-text-muted)] mb-6">
            {t("Loading the keymap…")}
          </p>
        )}
        {token && loadState === "error" && (
          <div
            role="alert"
            className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 mb-6"
          >
            <p className="text-sm text-red-500">
              {t("Failed to load the keymap.")} {loadError}
            </p>
            <button
              type="button"
              className="btn-ghost border border-[var(--color-border)] px-3 py-1.5 text-sm mt-2"
              onClick={() => void load(token)}
            >
              <IconRefresh size={16} className="inline mr-1" />
              {t("Retry")}
            </button>
          </div>
        )}

        {loadState === "ready" && parsed && (
          <>
            <div className="flex items-center justify-between mb-4">
              <p className="text-sm text-[var(--color-text-muted)]">
                {CONFIG_REPO_FULL_NAME} / {KEYMAP_FILE_PATH}
              </p>
              <button
                type="button"
                className="btn-ghost border border-[var(--color-border)] px-3 py-1.5 text-sm"
                onClick={() => void load(token)}
                disabled={building}
              >
                <IconRefresh size={16} className="inline mr-1" />
                {t("Reload")}
              </button>
            </div>

            {/* Macros */}
            <section className="glass-card p-5 mb-6">
              <h2 className="text-lg font-medium text-[var(--color-text)] mb-3">
                {t("Macros")}
              </h2>
              {macros.length === 0 && (
                <p className="text-sm text-[var(--color-text-muted)] mb-3">
                  {t("No macros defined yet.")}
                </p>
              )}
              {behaviors.map((def, index) =>
                def.kind === "macro" ? (
                  <MacroEditor
                    key={`${generation}-macro-${index}`}
                    def={def}
                    onChange={(patch) => updateBehavior(index, patch)}
                    onDelete={() => removeBehavior(index)}
                  />
                ) : null,
              )}
              <button
                type="button"
                className="btn-ghost border border-[var(--color-border)] px-3 py-2 text-sm"
                onClick={addMacro}
              >
                <IconPlus size={16} className="inline mr-1" />
                {t("Add macro")}
              </button>
            </section>

            {/* Tap dances */}
            <section className="glass-card p-5 mb-6">
              <h2 className="text-lg font-medium text-[var(--color-text)] mb-3">
                {t("Tap dances")}
              </h2>
              {tapDances.length === 0 && (
                <p className="text-sm text-[var(--color-text-muted)] mb-3">
                  {t("No tap dances defined yet.")}
                </p>
              )}
              {behaviors.map((def, index) =>
                def.kind === "tapdance" ? (
                  <TapDanceEditor
                    key={`${generation}-tapdance-${index}`}
                    def={def}
                    onChange={(patch) => updateBehavior(index, patch)}
                    onDelete={() => removeBehavior(index)}
                  />
                ) : null,
              )}
              <button
                type="button"
                className="btn-ghost border border-[var(--color-border)] px-3 py-2 text-sm"
                onClick={addTapDance}
              >
                <IconPlus size={16} className="inline mr-1" />
                {t("Add tap dance")}
              </button>
            </section>

            {/* Combos */}
            <section className="glass-card p-5 mb-6">
              <h2 className="text-lg font-medium text-[var(--color-text)] mb-3">
                {t("Combos")}
              </h2>
              {combos.length === 0 && (
                <p className="text-sm text-[var(--color-text-muted)] mb-3">
                  {t("No combos defined yet.")}
                </p>
              )}
              {combos.map((def, index) => (
                <ComboEditor
                  key={`${generation}-combo-${index}`}
                  def={def}
                  labels={parsed.layer0Labels}
                  onChange={(patch) => updateCombo(index, patch)}
                  onDelete={() => removeCombo(index)}
                />
              ))}
              <button
                type="button"
                className="btn-ghost border border-[var(--color-border)] px-3 py-2 text-sm"
                onClick={addCombo}
              >
                <IconPlus size={16} className="inline mr-1" />
                {t("Add combo")}
              </button>
            </section>

            {rawBehaviors.length > 0 && (
              <p className="text-sm text-[var(--color-text-muted)] mb-6">
                {t("Other behaviors are kept as-is:")}{" "}
                {rawBehaviors.map((def) => def.name).join(", ")}
              </p>
            )}

            {/* Build */}
            <section className="glass-card p-5 mb-6">
              <h2 className="text-lg font-medium text-[var(--color-text)] mb-3">
                {t("Build firmware")}
              </h2>
              {validationErrors.length > 0 && (
                <div
                  role="alert"
                  className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 mb-4"
                >
                  <ul className="list-disc pl-5 space-y-1">
                    {validationErrors.map((error, index) => (
                      <li key={index} className="text-sm text-red-500">
                        {error.name ? `${error.name}: ` : ""}
                        {t(VALIDATION_MESSAGES[error.code])}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="btn-electric px-4 py-2 text-sm"
                  onClick={() => void startBuild()}
                  disabled={building}
                >
                  {t("Build firmware")}
                </button>
                {buildState === "committing" && (
                  <span className="text-sm text-[var(--color-text-muted)]">
                    {t("Committing the keymap…")}
                  </span>
                )}
                {buildState === "waiting-run" && (
                  <span className="text-sm text-[var(--color-text-muted)]">
                    {t("Waiting for the build to start…")}
                  </span>
                )}
                {buildState === "running" && (
                  <span className="text-sm text-[var(--color-text-muted)]">
                    {t("Building… (this takes a few minutes)")}
                  </span>
                )}
                {buildState === "downloading" && (
                  <span className="text-sm text-[var(--color-text-muted)]">
                    {t("Downloading the firmware…")}
                  </span>
                )}
                {buildState === "done" && (
                  <span className="text-sm text-[var(--color-text)]">
                    {t("Build succeeded.")}
                  </span>
                )}
                {runUrl && (
                  <a
                    href={runUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-[var(--color-electric)] hover:underline"
                  >
                    {t("Open the workflow run")}
                  </a>
                )}
              </div>
              {buildState === "failed" && buildError && (
                <p role="alert" className="text-sm text-red-500 mt-3">
                  {buildError}
                </p>
              )}
            </section>

            {/* Flash */}
            {firmware && (
              <section className="glass-card p-5 mb-6">
                <h2 className="text-lg font-medium text-[var(--color-text)] mb-3">
                  {t("Write firmware")}
                </h2>
                <p className="text-sm text-[var(--color-text-secondary)] leading-relaxed mb-4">
                  {t(
                    "Turn the keyboard's power switch OFF and connect it by USB. The NRF52BOOT drive appears; pick that drive in the dialog. Write the left and right sides one at a time.",
                  )}
                </p>
                {!flashSupported && (
                  <p className="text-sm text-[var(--color-text-muted)] mb-4">
                    {t(
                      "Direct writing needs desktop Chrome or Edge. You can still download the UF2 files below and copy them onto the drive manually.",
                    )}
                  </p>
                )}
                {[
                  ["left", leftFlash] as const,
                  ["right", rightFlash] as const,
                ].map(([side, flash]) => (
                  <div
                    key={side}
                    className="flex flex-wrap items-center gap-3 mb-3"
                  >
                    <button
                      type="button"
                      className="btn-electric px-4 py-2 text-sm"
                      disabled={!flashSupported || flash.state === "writing"}
                      onClick={() => void flashSide(side)}
                    >
                      <IconUsb size={16} className="inline mr-1" />
                      {side === "left" ? t("Write left") : t("Write right")}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost border border-[var(--color-border)] px-3 py-2 text-sm"
                      onClick={() =>
                        downloadUf2(
                          side === "left" ? firmware.left : firmware.right,
                          side === "left"
                            ? firmware.leftName
                            : firmware.rightName,
                        )
                      }
                    >
                      <IconDownload size={16} className="inline mr-1" />
                      {side === "left"
                        ? t("Download left UF2")
                        : t("Download right UF2")}
                    </button>
                    {flash.state === "writing" && (
                      <span className="text-sm text-[var(--color-text-muted)]">
                        {t("Writing…")}
                      </span>
                    )}
                    {flash.message && (
                      <span
                        className={`text-sm ${
                          flash.state === "error"
                            ? "text-red-500"
                            : "text-[var(--color-text-secondary)]"
                        }`}
                      >
                        {flash.message}
                      </span>
                    )}
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function uniqueName(
  base: string,
  behaviors: BehaviorDefinition[],
  combos: ComboDefinition[],
): string {
  const used = new Set([
    ...behaviors.map((def) => def.name),
    ...combos.map((def) => def.name),
  ]);
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}_${suffix}`)) suffix++;
  return `${base}_${suffix}`;
}
