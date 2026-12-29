import { $ } from "./dom";

/** The elements of one row in the file list. */
export interface FileRow {
  readonly root: HTMLLIElement;
  readonly thumb: HTMLImageElement;
  readonly name: HTMLParagraphElement;
  readonly detail: HTMLParagraphElement;
  readonly privacy: HTMLParagraphElement;
  readonly sizeLine: HTMLSpanElement;
  readonly savings: HTMLSpanElement;
  readonly compare: HTMLButtonElement;
  readonly download: HTMLAnchorElement;
  readonly remove: HTMLButtonElement;
}

/**
 * Clones the row `<template>` and looks up its parts once.
 *
 * A `<template>`'s content is inert HTML that the browser parses but doesn't
 * render; cloning it is faster and safer than building rows from strings
 * (no risk of injecting HTML through a file name, because names are only
 * ever assigned with `textContent`).
 */
export function createFileRow(template: HTMLTemplateElement): FileRow {
  const fragment = template.content.cloneNode(true) as DocumentFragment;
  const root = $("li", HTMLLIElement, fragment);
  return {
    root,
    thumb: $(".thumb img", HTMLImageElement, root),
    name: $(".file-name", HTMLParagraphElement, root),
    detail: $(".file-detail", HTMLParagraphElement, root),
    privacy: $(".file-privacy", HTMLParagraphElement, root),
    sizeLine: $(".file-size-line", HTMLSpanElement, root),
    savings: $(".savings", HTMLSpanElement, root),
    compare: $(".compare-button", HTMLButtonElement, root),
    download: $(".download-button", HTMLAnchorElement, root),
    remove: $(".remove-button", HTMLButtonElement, root),
  };
}
