import { formatBytes } from "./format";

/** Files above this are refused outright to protect the tab's memory. */
export const MAX_FILE_BYTES = 100 * 1024 * 1024;
/** Files above this get a "this may take a while" warning. */
export const WARN_FILE_BYTES = 25 * 1024 * 1024;

const ACCEPTED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

export type FileCheck =
  { readonly ok: true; readonly warning?: string } | { readonly ok: false; readonly error: string };

/**
 * Quick checks before reading a file.
 *
 * This is only a first filter for fast feedback: the browser-reported MIME
 * type comes from the file extension and can be wrong or empty. The Rust
 * engine makes the real decision by reading the file's magic bytes.
 */
export function checkFile(file: Pick<File, "size" | "type">): FileCheck {
  if (file.size === 0) return { ok: false, error: "This file is empty." };
  if (file.size > MAX_FILE_BYTES) {
    return {
      ok: false,
      error: `This file is ${formatBytes(file.size)}. Featherpix handles files up to ${formatBytes(MAX_FILE_BYTES)}.`,
    };
  }
  if (file.type !== "" && !ACCEPTED_TYPES.has(file.type)) {
    return {
      ok: false,
      error: "This file type isn't supported. Featherpix accepts PNG, JPEG and WebP images.",
    };
  }
  if (file.size > WARN_FILE_BYTES) {
    return { ok: true, warning: "Large file: this may take a few seconds." };
  }
  return { ok: true };
}
