import type { DomPath, ReadonlyComment } from './types.js';

/**
 * Readonly comment hooks — render markers on DOM nodes; no threaded review.
 * TODO: wire overlay markers into the live preview once select bridge lands.
 */

export interface CommentHooks {
  setComments(comments: ReadonlyComment[]): void;
  getComments(): ReadonlyComment[];
  findByPath(path: DomPath): ReadonlyComment[];
  clear(): void;
}

export function createCommentHooks(
  initial: ReadonlyComment[] = [],
): CommentHooks {
  let comments = [...initial];

  return {
    setComments(next) {
      comments = [...next];
      // TODO: notify host / re-render markers
    },
    getComments() {
      return [...comments];
    },
    findByPath(path) {
      return comments.filter((c) => c.path.cssPath === path.cssPath);
    },
    clear() {
      comments = [];
    },
  };
}
