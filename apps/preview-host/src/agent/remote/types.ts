/** Swappable forge / remote backend for push + merge request creation. */

export interface PushAndCreateMrRequest {
  repoRoot: string;
  /** Local design branch to push (must already exist). */
  branch: string;
  /** Base branch for the MR (default usually `main`). */
  base: string;
  title: string;
  body: string;
}

export interface PushAndCreateMrResult {
  /** Absolute URL of the created merge request / pull request. */
  mrUrl: string;
  /** Numeric or string identifier when the forge provides one. */
  mrId?: string;
  branch: string;
  base: string;
  /** True when commits were pushed in this call. */
  pushed: boolean;
  /** Adapter that performed the action. */
  adapterId: string;
  /** Optional human-readable note (e.g. mock / dry-run). */
  note?: string;
}

/**
 * Remote forge adapter.
 *
 * Locked product rules:
 * - Push happens only immediately before creating the MR.
 * - No in-service approval workflow — review stays on the forge.
 */
export interface RemoteAdapter {
  readonly id: string;
  pushAndCreateMr(
    req: PushAndCreateMrRequest,
  ): Promise<PushAndCreateMrResult>;
}
