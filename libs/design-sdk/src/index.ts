/**
 * @wuk-design/design-sdk
 *
 * Thin Angular library for apps embedded in the WUK Design shell.
 */

export { enableDesignHost } from './lib/bridge';
export type { DesignHostHandle } from './lib/bridge';
export { provideDesignHost } from './lib/provide-design-host';
export { buildCssPath, elementToDomPath } from './lib/dom-path';
export { createCommentHooks } from './lib/comments';
export type { CommentHooks } from './lib/comments';
export { createCommentOverlay } from './lib/comment-overlay';
export type { CommentOverlay } from './lib/comment-overlay';
export { createSelectOverlay } from './lib/select-overlay';
export type { SelectOverlay } from './lib/select-overlay';
export type {
  BridgeMessage,
  DesignHostOptions,
  DomPath,
  ReadonlyComment,
  SelectPayload,
} from './lib/types';
