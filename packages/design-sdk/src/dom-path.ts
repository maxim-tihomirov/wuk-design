import type { DomPath } from './types.js';

/**
 * Build a simple CSS path for a DOM element.
 * Good enough for MVP targeting; kit-level semantics come later.
 */
export function buildCssPath(el: Element): string {
  const segments: string[] = [];
  let current: Element | null = el;

  while (current && current.nodeType === Node.ELEMENT_NODE) {
    let segment = current.tagName.toLowerCase();
    if (current.id) {
      segment += `#${CSS.escape(current.id)}`;
      segments.unshift(segment);
      break;
    }
    const parent: Element | null = current.parentElement;
    if (parent) {
      const siblings = Array.from(parent.children).filter(
        (c) => c.tagName === current!.tagName,
      );
      if (siblings.length > 1) {
        const index = siblings.indexOf(current) + 1;
        segment += `:nth-of-type(${index})`;
      }
    }
    segments.unshift(segment);
    current = parent;
  }

  return segments.join(' > ');
}

export function elementToDomPath(el: Element): DomPath {
  const text = el.textContent?.trim().slice(0, 80) || undefined;
  return {
    cssPath: buildCssPath(el),
    tagName: el.tagName.toLowerCase(),
    textSnippet: text,
  };
}
