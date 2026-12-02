import { elementToDomPath } from './dom-path';
import { createCommentHooks } from './comments';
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
  const comments = createCommentHooks(options.initialComments);
  let selectMode = false;
  let disposed = false;

  function post(message: BridgeMessage) {
    if (disposed) return;
    window.parent?.postMessage(message, shellOrigin);
  }

  function onMessage(event: MessageEvent) {
    if (shellOrigin !== '*' && event.origin !== shellOrigin) return;
    const data = event.data as BridgeMessage | undefined;
    if (!data || typeof data !== 'object' || !('type' in data)) return;

    switch (data.type) {
      case 'wuk:select-mode':
        selectMode = data.enabled;
        document.documentElement.classList.toggle(
          'wuk-select-mode',
          selectMode,
        );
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

  function onClick(event: MouseEvent) {
    if (!selectMode) return;
    event.preventDefault();
    event.stopPropagation();
    const target = event.target;
    if (!(target instanceof Element)) return;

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
  post({ type: 'wuk:ready', version: SDK_VERSION });

  return {
    comments,
    setSelectMode(enabled: boolean) {
      selectMode = enabled;
      document.documentElement.classList.toggle('wuk-select-mode', enabled);
    },
    dispose() {
      disposed = true;
      window.removeEventListener('message', onMessage);
      document.removeEventListener('click', onClick, true);
      document.documentElement.classList.remove('wuk-select-mode');
    },
  };
}

export type DesignHostHandle = ReturnType<typeof enableDesignHost>;
