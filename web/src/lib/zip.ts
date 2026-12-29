import { zipSync, type Zippable } from "fflate";

/**
 * Makes file names unique for a ZIP: `a.webp, a.webp` → `a.webp, a (2).webp`.
 *
 * Comparison ignores case because Windows and macOS treat `Photo.webp` and
 * `photo.webp` as the same file, and extracting would overwrite one of them.
 */
export function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((original) => {
    const name = safeEntryName(original);
    const dot = name.lastIndexOf(".");
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    let candidate = name;
    for (let n = 2; used.has(candidate.toLowerCase()); n++) {
      candidate = `${base} (${String(n)})${ext}`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}

/**
 * Strips path separators and leading dots so an entry can't escape the folder
 * it's extracted into ("zip slip", e.g. a name like `../../.bashrc`).
 * Browser `File` names never contain paths, but we don't rely on that.
 */
function safeEntryName(name: string): string {
  const cleaned = name.replace(/[/\\]/g, "_").replace(/^\.+/, "").trim();
  return cleaned || "image";
}

/**
 * Packs files into a ZIP archive, entirely in the browser.
 *
 * Uses level 0 ("store"): the images are already compressed, so deflating
 * them again would cost time and save almost nothing.
 */
export async function buildZip(files: readonly { name: string; blob: Blob }[]): Promise<Blob> {
  const names = uniqueNames(files.map((f) => f.name));
  const entries: Zippable = {};
  for (const [index, file] of files.entries()) {
    const name = names[index] ?? `image-${String(index + 1)}`;
    entries[name] = [new Uint8Array(await file.blob.arrayBuffer()), { level: 0 }];
  }
  const zipped = zipSync(entries, { level: 0 });
  return new Blob([zipped], { type: "application/zip" });
}
