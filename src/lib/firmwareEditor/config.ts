/**
 * Constants for the firmware editor page.
 *
 * The editor talks to exactly one GitHub repository (the keypad-duo ZMK
 * config repo) and one file inside it. Keeping the values here means the
 * rest of the feature never hard-codes them.
 */

export const GITHUB_API_BASE = "https://api.github.com";

export const CONFIG_REPO_OWNER = "ntakei";
export const CONFIG_REPO_NAME = "keypad-duo-zmk-config";
export const CONFIG_REPO_FULL_NAME = `${CONFIG_REPO_OWNER}/${CONFIG_REPO_NAME}`;
export const CONFIG_REPO_URL = `https://github.com/${CONFIG_REPO_FULL_NAME}`;

/** Path of the keymap file inside the config repository. */
export const KEYMAP_FILE_PATH = "config/keymap.keymap";

/** Name of the GitHub Actions artifact that carries the built firmware. */
export const FIRMWARE_ARTIFACT_NAME = "firmware";

/** Commit message used for keymap updates committed from the editor. */
export const COMMIT_MESSAGE =
  "Update keymap definitions via DYA Studio firmware editor";

/**
 * localStorage key for the fine-grained personal access token. Follows the
 * `dya-studio-` prefix convention used by the theme/language storage.
 */
export const PAT_STORAGE_KEY = "dya-studio-firmware-editor-pat";

/** How often to poll GitHub Actions while a build is running. */
export const BUILD_POLL_INTERVAL_MS = 5000;

/** Give up polling after this long; the build normally takes ~4 minutes. */
export const BUILD_POLL_TIMEOUT_MS = 15 * 60 * 1000;
