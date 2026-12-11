/** DOM selection context forwarded from the shell chat (design-sdk SelectPayload shape). */
export interface AgentDomPath {
  cssPath: string;
  xpath?: string;
  tagName?: string;
  textSnippet?: string;
}

export interface AgentSelectContext {
  path: AgentDomPath;
  rect?: { x: number; y: number; width: number; height: number };
  selectedAt: string;
}

/** One file mutation proposed by an LLM adapter (or the mock adapter). */
export interface ProposedFileEdit {
  /** Path relative to the app worktree root. */
  path: string;
  /** Full file contents after the edit. */
  content: string;
  /** Short human-readable description of what changed. */
  summary: string;
}

export interface EditContext {
  message: string;
  selected?: AgentSelectContext | null;
  worktreePath: string;
  /** Absolute paths the adapter may read (sourceRoots from design.config). */
  sourceRoots: string[];
  styleRoots: string[];
}

/** Swappable LLM / codegen backend for the single Design Agent. */
export interface LlmAdapter {
  readonly id: string;
  proposeEdits(ctx: EditContext): Promise<ProposedFileEdit[]>;
}

/** One draft change recorded on the active design branch (local only). */
export interface DraftChange {
  id: string;
  branch: string;
  message: string;
  summary: string;
  files: Array<{ path: string; summary: string }>;
  selectedPath?: string;
  /** Local git commit SHA on the design branch, when recorded. */
  commitSha?: string;
  createdAt: string;
  adapterId: string;
}

export interface AgentEditRequest {
  message: string;
  selected?: AgentSelectContext | null;
}

export interface AgentEditResult {
  change: DraftChange;
  branch: string;
  branchCreated: boolean;
  history: DraftChange[];
  reply: string;
}

export interface AgentStateSnapshot {
  branch: string | null;
  history: DraftChange[];
  branches: Array<{ name: string; active: boolean; draft: boolean }>;
}
