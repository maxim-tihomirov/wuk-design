import { elementToDomPath } from './dom-path';
import { createCommentHooks } from './comments';
import { createSelectOverlay } from './select-overlay';
import type {
  BridgeMessage,
  DesignHostOptions,
  SelectPayload,
} from './types';

const SDK_VERSION = '0.1.0';

/**
 * Enable the design host bridge inside the target app (preview iframe).
 * Call once at app bootstrap (e.g. from provideDesignHost / main.ts).
 */
export function enableDesignHost(options: DesignHostOptions = {}) {
  if (typeof window === 'undefined') {
    return { dispose: () => undefined };
  }

  const shellOrigin = options.shellOrigin ?? '*';
  const comments = createCommentHooks(options.initialComments, document);
  const overlay = createSelectOverlay(document);
  let selectMode = false;
  let disposed = false;

  function post(message: BridgeMessage) {
    if (disposed) return;
    window.parent?.postMessage(message, shellOrigin);
  }

  function setSelectMode(enabled: boolean) {
    selectMode = enabled;
    overlay.setEnabled(enabled);
    if (!enabled) {
      overlay.highlightHover(null);
    }
  }

  function onMessage(event: MessageEvent) {
    if (shellOrigin !== '*' && event.origin !== shellOrigin) return;
    const data = event.data as BridgeMessage | undefined;
    if (!data || typeof data !== 'object' || !('type' in data)) return;

    switch (data.type) {
      case 'wuk:select-mode':
        setSelectMode(data.enabled);
        break;
      case 'wuk:comments':
        comments.setComments(data.comments);
        break;
      case 'wuk:ping':
        post({ type: 'wuk:pong' });
        break;
      default:
        break;
    }
  }

  function onPointerMove(event: PointerEvent) {
    if (!selectMode || disposed) return;
    const target = event.target;
    if (!(target instanceof Element)) {
      overlay.highlightHover(null);
      return;
    }
    overlay.highlightHover(target);
  }

  function onPointerLeave() {
    if (!selectMode) return;
    overlay.highlightHover(null);
  }

  function onClick(event: MouseEvent) {
    if (!selectMode) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target === document.documentElement || target === document.body) return;

    overlay.setSelected(target);

    const payload: SelectPayload = {
      path: elementToDomPath(target),
      rect: (() => {
        const r = target.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      })(),
      selectedAt: new Date().toISOString(),
    };

    options.onSelect?.(payload);
    post({ type: 'wuk:select', payload });
  }

  window.addEventListener('message', onMessage);
  document.addEventListener('click', onClick, true);
  document.addEventListener('pointermove', onPointerMove, true);
  document.documentElement.addEventListener('pointerleave', onPointerLeave);
  post({ type: 'wuk:ready', version: SDK_VERSION });

  return {
    comments,
    setSelectMode,
    dispose() {
      disposed = true;
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onClick, true);
      document.removeEventListener('pointermove', onPointerMove, true);
      document.documentElement.removeEventListener(
        'pointerleave',
        onPointerLeave,
      );
      comments.dispose();
      overlay.dispose();
    },
  };
}

export type DesignHostHandle = ReturnType<typeof enableDesignHost>;
