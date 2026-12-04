/**
 * Visual overlay for DOM select mode: hover outline + locked selection outline.
 * Injected into the preview document; no framework dependency.
 */

const STYLE_ID = 'wuk-design-select-styles';
const HOVER_CLASS = 'wuk-select-hover';
const SELECTED_CLASS = 'wuk-select-selected';

const STYLES = `
html.wuk-select-mode,
html.wuk-select-mode * {
  cursor: crosshair !important;
}
html.wuk-select-mode .${HOVER_CLASS} {
  outline: 2px solid #2f9e6a !important;
  outline-offset: 2px !important;
  background-color: rgba(47, 158, 106, 0.12) !important;
}
html.wuk-select-mode .${SELECTED_CLASS} {
  outline: 2px solid #0b6e4f !important;
  outline-offset: 2px !important;
  background-color: rgba(11, 110, 79, 0.18) !important;
}
`;

export interface SelectOverlay {
  setEnabled(enabled: boolean): void;
  highlightHover(el: Element | null): void;
  setSelected(el: Element | null): void;
  dispose(): void;
}

export function createSelectOverlay(doc: Document = document): SelectOverlay {
  let hoverEl: Element | null = null;
  let selectedEl: Element | null = null;
  let styleEl = doc.getElementById(STYLE_ID) as HTMLStyleElement | null;

  if (!styleEl) {
    styleEl = doc.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = STYLES;
    doc.head.appendChild(styleEl);
  }

  function clearHover() {
    hoverEl?.classList.remove(HOVER_CLASS);
    hoverEl = null;
  }

  function clearSelected() {
    selectedEl?.classList.remove(SELECTED_CLASS);
    selectedEl = null;
  }

  return {
    setEnabled(enabled) {
      doc.documentElement.classList.toggle('wuk-select-mode', enabled);
      if (!enabled) {
        clearHover();
      }
    },
    highlightHover(el) {
      if (el === hoverEl) return;
      clearHover();
      if (!el || el === selectedEl) return;
      // Skip html/body — picking the whole page is rarely useful.
      if (el === doc.documentElement || el === doc.body) return;
      hoverEl = el;
      hoverEl.classList.add(HOVER_CLASS);
    },
    setSelected(el) {
      clearHover();
      clearSelected();
      if (!el) return;
      if (el === doc.documentElement || el === doc.body) return;
      selectedEl = el;
      selectedEl.classList.add(SELECTED_CLASS);
    },
    dispose() {
      clearHover();
      clearSelected();
      doc.documentElement.classList.remove('wuk-select-mode');
      styleEl?.remove();
      styleEl = null;
    },
  };
}
