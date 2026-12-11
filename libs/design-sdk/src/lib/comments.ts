import { createCommentOverlay, type CommentOverlay } from './comment-overlay';
import type { DomPath, ReadonlyComment } from './types';

/**
 * Readonly comment hooks — markers on DOM nodes by path; no threaded review.
 */

export interface CommentHooks {
  setComments(comments: ReadonlyComment[]): void;
  getComments(): ReadonlyComment[];
  findByPath(path: DomPath): ReadonlyComment[];
  clear(): void;
  dispose(): void;
}

export function createCommentHooks(
  initial: ReadonlyComment[] = [],
  doc: Document = document,
): CommentHooks {
  let comments = [...initial];
  let overlay: CommentOverlay | null =
    typeof doc !== 'undefined' ? createCommentOverlay(doc) : null;

  function sync() {
    overlay?.render(comments);
  }

  sync();

  return {
    setComments(next) {
      comments = [...next];
      sync();
    },
    getComments() {
      return [...comments];
    },
    findByPath(path) {
      return comments.filter((c) => c.path.cssPath === path.cssPath);
    },
    clear() {
      comments = [];
      sync();
    },
    dispose() {
      overlay?.dispose();
      overlay = null;
      comments = [];
    },
  };
}
