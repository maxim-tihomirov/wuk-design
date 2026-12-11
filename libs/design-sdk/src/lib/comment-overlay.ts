import type { ReadonlyComment } from './types';

/**
 * Readonly comment markers anchored to DOM nodes by CSS path.
 * Visual only — no threaded review / approve in the preview.
 */

const STYLE_ID = 'wuk-design-comment-styles';
const ROOT_ID = 'wuk-design-comment-root';
const MARKER_CLASS = 'wuk-comment-marker';

const STYLES = `
#${ROOT_ID} {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 0;
  overflow: visible;
  pointer-events: none;
  z-index: 2147483000;
}
.${MARKER_CLASS} {
  position: absolute;
  width: 22px;
  height: 22px;
  margin: 0;
  padding: 0;
  border: 2px solid #0b6e4f;
  border-radius: 50%;
  background: #e8f7ef;
  color: #0b3d2c;
  font: 700 11px/18px ui-sans-serif, system-ui, sans-serif;
  text-align: center;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
  pointer-events: auto;
  cursor: default;
  transform: translate(-50%, -50%);
}
.${MARKER_CLASS}:hover,
.${MARKER_CLASS}:focus-visible {
  outline: 2px solid #2f9e6a;
  outline-offset: 2px;
  z-index: 1;
}
.${MARKER_CLASS}__tip {
  display: none;
  position: absolute;
  left: 50%;
  top: calc(100% + 6px);
  transform: translateX(-50%);
  min-width: 140px;
  max-width: 240px;
  padding: 0.45rem 0.55rem;
  border-radius: 6px;
  border: 1px solid #2a3831;
  background: #171e1b;
  color: #e8efe9;
  font: 400 12px/1.35 ui-sans-serif, system-ui, sans-serif;
  text-align: left;
  white-space: pre-wrap;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  z-index: 2;
}
.${MARKER_CLASS}:hover .${MARKER_CLASS}__tip,
.${MARKER_CLASS}:focus-visible .${MARKER_CLASS}__tip {
  display: block;
}
`;

export interface CommentOverlay {
  render(comments: ReadonlyComment[]): void;
  dispose(): void;
}

export function createCommentOverlay(doc: Document = document): CommentOverlay {
  let styleEl = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = STYLES;
    doc.head.appendChild(styleEl);
  }

  let root = doc.getElementById(ROOT_ID) as HTMLDivElement | null;
  if (!root) {
    root = doc.createElement('div');
    root.id = ROOT_ID;
    root.setAttribute('aria-hidden', 'true');
    (doc.body ?? doc.documentElement).appendChild(root);
  }

  let comments: ReadonlyComment[] = [];
  let disposed = false;

  function placeMarkers() {
    if (disposed || !root) return;
    root.replaceChildren();

    const scrollX = doc.defaultView?.scrollX ?? 0;
    const scrollY = doc.defaultView?.scrollY ?? 0;

    const stackCounts = new Map<string, number>();

    comments.forEach((comment, index) => {
      let el: Element | null = null;
      try {
        el = doc.querySelector(comment.path.cssPath);
      } catch {
        el = null;
      }
      if (!el) return;

      const rect = el.getBoundingClientRect();
      const stackKey = comment.path.cssPath;
      const stackIndex = stackCounts.get(stackKey) ?? 0;
      stackCounts.set(stackKey, stackIndex + 1);

      const marker = doc.createElement('button');
      marker.type = 'button';
      marker.className = MARKER_CLASS;
      marker.textContent = String(index + 1);
      marker.title = comment.body;
      marker.setAttribute('aria-label', `Comment: ${comment.body}`);
      // Offset stacked markers on the same node so each stays visible.
      marker.style.left = `${rect.left + scrollX + rect.width - 4 + stackIndex * 14}px`;
      marker.style.top = `${rect.top + scrollY + 4 + stackIndex * 14}px`;

      const tip = doc.createElement('span');
      tip.className = `${MARKER_CLASS}__tip`;
      tip.textContent = comment.body;
      marker.appendChild(tip);

      root!.appendChild(marker);
    });
  }

  const onScrollOrResize = () => placeMarkers();
  doc.defaultView?.addEventListener('scroll', onScrollOrResize, true);
  doc.defaultView?.addEventListener('resize', onScrollOrResize);

  return {
    render(next) {
      comments = [...next];
      placeMarkers();
    },
    dispose() {
      disposed = true;
      doc.defaultView?.removeEventListener('scroll', onScrollOrResize, true);
      doc.defaultView?.removeEventListener('resize', onScrollOrResize);
      root?.remove();
      root = null;
      styleEl?.remove();
      styleEl = null;
      comments = [];
    },
  };
}
