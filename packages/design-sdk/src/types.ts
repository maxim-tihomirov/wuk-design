/**
 * Shared types for the WUK Design host ↔ app bridge.
 * Keep this package framework-thin; Angular peers are optional.
 */

/** CSS/DOM path identifying a selected node in the live preview. */
export interface DomPath {
  /** Absolute CSS selector-ish path from document root. */
  cssPath: string;
  /** Optional XPath for richer targeting. */
  xpath?: string;
  /** Tag / role hints for the agent. */
  tagName?: string;
  textSnippet?: string;
}

/** Payload posted from the preview iframe when the user selects a node. */
export interface SelectPayload {
  path: DomPath;
  /** Bounding box relative to the iframe viewport. */
  rect?: { x: number; y: number; width: number; height: number };
  /** ISO timestamp of the select action. */
  selectedAt: string;
}

/** Readonly comment anchored to a DOM path (no threaded review in-service). */
export interface ReadonlyComment {
  id: string;
  path: DomPath;
  body: string;
  author?: string;
  createdAt: string;
}

/** Messages exchanged over postMessage between shell and preview. */
export type BridgeMessage =
  | { type: 'wuk:ready'; version: string }
  | { type: 'wuk:select'; payload: SelectPayload }
  | { type: 'wuk:select-mode'; enabled: boolean }
  | { type: 'wuk:comments'; comments: ReadonlyComment[] }
  | { type: 'wuk:ping' }
  | { type: 'wuk:pong' };

export interface DesignHostOptions {
  /** Origin of the WUK Design shell (postMessage target). */
  shellOrigin?: string;
  /** Called when select mode yields a node. */
  onSelect?: (payload: SelectPayload) => void;
  /** Initial readonly comments to render. */
  initialComments?: ReadonlyComment[];
}
