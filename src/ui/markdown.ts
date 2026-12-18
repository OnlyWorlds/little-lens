/**
 * A text field's Markdown, drawn. The standard says a text field may hold Markdown and a reader shows it as it is
 * or drawn; Little Lens draws it with the SDK's `markdownToHtml`, the standard's set: headings, emphasis and strong,
 * strike, lists, quotes, code, rules, tables, and links on http and https. It never draws raw HTML and never fetches
 * an image (its alt text with its link), so this is the one place markup made from a world's text enters the page.
 *
 * An `ow://` link is read by the SDK's `readOwHref` against the elements this view holds: one it holds is a link to
 * that element's page here, the writer's label as its text and the element's name in its title; any other is its
 * label as text. A line break inside a paragraph is kept, as the plain text kept it.
 */

import { escapeHtmlText, isMarkdownField, markdownToHtml, readOwHref } from '@onlyworlds/sdk';

/** What the drawing needs of the view: the elements it holds, by id. */
export interface DrawLinks {
  /** The element's name when this view holds it (an own id only), '' when held but not named here, else null. */
  nameOf: (id: string) => string | null;
  /** The address of a held element's page here, or null when this view gives it none. */
  hrefOf: (id: string) => string | null;
}

/** The HTML for a text: pure, so a test reads it in Node. */
export function markdownHtml(text: string, links: DrawLinks): string {
  const owLink = (address: string, labelHtml: string): string | null => {
    const read = readOwHref(address, (id) => links.nameOf(id) !== null);
    if (!read || read.heldId === null) return null;
    const href = links.hrefOf(read.heldId);
    if (href === null) return null;
    const name = links.nameOf(read.heldId);
    const title = name ? ` title="${escapeHtmlText(name)}"` : '';
    return `<a class="mdlink" href="${escapeHtmlText(href)}"${title}>${labelHtml}</a>`;
  };
  return markdownToHtml(text, { breaks: true, owLink });
}

/** Whether a field of a type is drawn: the SDK's one rule for every reader that draws an element's fields. */
export function drawsField(type: string, field: string): boolean {
  return isMarkdownField(type, field);
}

/** A block holding the drawn text. `cls` names the block for the sheet; `dir` its direction, when given. */
export function drawnBlock(text: string, links: DrawLinks, cls: string, dir?: 'auto'): HTMLElement {
  const div = document.createElement('div');
  div.className = `md ${cls}`;
  if (dir) div.dir = dir;
  div.innerHTML = markdownHtml(text, links);
  return div;
}
