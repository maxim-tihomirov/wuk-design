/**
 * @wuk-design/design-sdk
 *
 * Thin integration layer for apps embedded in the WUK Design shell.
 * Angular peer is optional — call enableDesignHost() from main.ts / APP_INITIALIZER.
 */

export { enableDesignHost } from './bridge.js';
export type { DesignHostHandle } from './bridge.js';
export { buildCssPath, elementToDomPath } from './dom-path.js';
export { createCommentHooks } from './comments.js';
export type { CommentHooks } from './comments.js';
export type {
  BridgeMessage,
  DesignHostOptions,
  DomPath,
  ReadonlyComment,
  SelectPayload,
} from './types.js';
