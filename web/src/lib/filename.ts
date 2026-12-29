/** The suffix inserted before the extension, e.g. `photo.featherpix.webp`. */
export const FEATHERPIX_SUFFIX = "featherpix";

/**
 * Builds the download name for a compressed file.
 *
 * Replaces the last extension (`my.photo.png` → `my.photo.webp`) and optionally
 * inserts the Featherpix suffix (`my.photo.featherpix.webp`), which keeps the
 * download from silently sitting next to, or overwriting, the original.
 */
export function outputFilename(original: string, extension: string, addSuffix: boolean): string {
  const name = original.trim() || "image";
  const dot = name.lastIndexOf(".");
  // A leading dot (".hidden") is part of the name, not an extension.
  const base = dot > 0 ? name.slice(0, dot) : name;
  return addSuffix ? `${base}.${FEATHERPIX_SUFFIX}.${extension}` : `${base}.${extension}`;
}
