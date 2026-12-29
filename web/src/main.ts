import "./styles/main.css";

/**
 * Lazily loads the Rust/WASM engine and reports its version.
 *
 * `import()` (dynamic import) makes Vite put the wasm-bindgen glue in a
 * separate chunk, so the page renders before the engine downloads. `init()`
 * fetches and instantiates the `.wasm` file; only after it resolves can we
 * call exported Rust functions. In Phase 1 this moves into a Web Worker.
 */
async function loadEngine(): Promise<string> {
  const wasm = await import("./wasm/featherpix_core.js");
  await wasm.default();
  return wasm.coreVersion();
}

const status = document.querySelector<HTMLParagraphElement>("#core-status");

loadEngine()
  .then((version) => {
    if (status) status.textContent = `Rust engine v${version} ready.`;
  })
  .catch((error: unknown) => {
    console.error("Failed to load the Featherpix engine", error);
    if (status) status.textContent = "Couldn't load the compression engine. Please reload.";
  });
