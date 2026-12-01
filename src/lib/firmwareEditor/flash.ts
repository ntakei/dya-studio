/**
 * Writing UF2 firmware to the keyboard's bootloader drive.
 *
 * The nRF52 bootloader (Adafruit UF2 bootloader) shows up as a USB mass
 * storage drive named NRF52BOOT when the keyboard is connected over USB
 * with its power switch off. Chrome's File System Access API lets the
 * user pick that drive and lets this page write the UF2 file into it.
 *
 * Two quirks shape this module:
 * - The drive must be verified before writing: it has to contain an
 *   `INFO_UF2.TXT` file whose contents mention "UF2". Writing firmware
 *   into a random folder the user picked by mistake must not happen.
 * - Once the UF2 is fully written, the bootloader reboots the keyboard
 *   and the drive disappears, which can make `writable.close()` fail.
 *   A close failure after a successful write is therefore reported as
 *   success with a note, not as an error.
 *
 * There is no published, verified precedent for this exact flow, and it
 * has not been verified on real hardware yet; `downloadUf2` below is the
 * manual fallback (save the file, copy it onto the drive by hand).
 */

/** Minimal typings for the File System Access API surface used here. */
interface FileSystemWritable {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
}

interface DirectoryHandleLike {
  getFileHandle(
    name: string,
    options?: { create?: boolean },
  ): Promise<{
    getFile(): Promise<{ text(): Promise<string> }>;
    createWritable(): Promise<FileSystemWritable>;
  }>;
}

interface WindowWithDirectoryPicker {
  showDirectoryPicker?: () => Promise<DirectoryHandleLike>;
}

export function isFlashSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as WindowWithDirectoryPicker).showDirectoryPicker ===
      "function"
  );
}

export interface FlashOutcome {
  ok: boolean;
  /** Set when the write succeeded but closing the stream reported an error. */
  closeErrorNote: boolean;
  /** Set when the user dismissed the directory picker. */
  cancelled: boolean;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

function isNotFoundError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "NotFoundError";
}

/**
 * Ask the user to pick the bootloader drive, verify it via INFO_UF2.TXT,
 * then write `data` as `fileName` into it.
 *
 * Throws an `Error` with a stable message key when the picked directory
 * is not a UF2 bootloader drive:
 * - "info-uf2-missing": no INFO_UF2.TXT in the picked directory,
 * - "info-uf2-mismatch": INFO_UF2.TXT exists but does not mention UF2.
 */
export async function writeUf2ToBootloaderDrive(
  data: Uint8Array,
  fileName: string,
): Promise<FlashOutcome> {
  const picker = (window as WindowWithDirectoryPicker).showDirectoryPicker;
  if (!picker) {
    throw new Error("file-system-access-unsupported");
  }

  let directory: DirectoryHandleLike;
  try {
    directory = await picker.call(window);
  } catch (error) {
    if (isAbortError(error)) {
      return { ok: false, closeErrorNote: false, cancelled: true };
    }
    throw error;
  }

  let infoText: string;
  try {
    const infoHandle = await directory.getFileHandle("INFO_UF2.TXT");
    infoText = await (await infoHandle.getFile()).text();
  } catch (error) {
    if (isNotFoundError(error)) {
      throw new Error("info-uf2-missing");
    }
    throw error;
  }
  if (!infoText.includes("UF2")) {
    throw new Error("info-uf2-mismatch");
  }

  const fileHandle = await directory.getFileHandle(fileName, {
    create: true,
  });
  const writable = await fileHandle.createWritable();
  await writable.write(data);
  try {
    await writable.close();
    return { ok: true, closeErrorNote: false, cancelled: false };
  } catch {
    // The bootloader reboots as soon as the UF2 is complete, so the drive
    // vanishing mid-close is the expected success path.
    return { ok: true, closeErrorNote: true, cancelled: false };
  }
}

/** Save a UF2 file as a download, for copying onto the drive manually. */
export function downloadUf2(data: Uint8Array, fileName: string): void {
  const blob = new Blob([data.buffer as ArrayBuffer], {
    type: "application/octet-stream",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
