/**
 * Finds an element and checks at runtime that it's the expected kind.
 *
 * `$("#quality", HTMLInputElement)` returns an `HTMLInputElement` or throws.
 * Unlike `querySelector<HTMLInputElement>(...)`, which merely *asserts* the type,
 * the `instanceof` check means TypeScript's type is actually guaranteed. Failing
 * loudly at startup beats silently doing nothing if HTML and code drift apart.
 */
export function $<T extends Element>(
  selector: string,
  type: abstract new (...args: never[]) => T,
  root: ParentNode = document,
): T {
  const element = root.querySelector(selector);
  if (!(element instanceof type)) {
    throw new Error(`Featherpix: expected ${selector} to be a ${type.name}`);
  }
  return element;
}
