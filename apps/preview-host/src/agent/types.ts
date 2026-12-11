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

export interface DesignBranchInfo {
  name: string;
  active: boolean;
  /** Still local-only (not pushed via Create MR in this session). */
  draft: boolean;
  /** Set after a successful Create MR push in this process. */
  pushed?: boolean;
  mrUrl?: string;
}

export interface AgentStateSnapshot {
  branch: string | null;
  history: DraftChange[];
  branches: DesignBranchInfo[];
}

export interface CreateMrRequest {
  title?: string;
  body?: string;
  /** Override base branch (default: WUK_DESIGN_MR_BASE or main). */
  base?: string;
}

export interface CreateMrResult {
  branch: string;
  base: string;
  mrUrl: string;
  mrId?: string;
  pushed: boolean;
  adapterId: string;
  note?: string;
  reply: string;
  agent: AgentStateSnapshot;
}

export interface SwitchBranchRequest {
  branch: string;
}

export interface SwitchBranchResult {
  branch: string;
  agent: AgentStateSnapshot;
  reply: string;
  /** True when worktree files were restored from the branch tip. */
  materialized?: boolean;
}

export interface NewBranchRequest {
  /** Optional slug / name; `design/` prefix is added when missing. */
  name?: string;
}

export interface NewBranchResult {
  branch: string;
  created: boolean;
  agent: AgentStateSnapshot;
  reply: string;
  materialized: boolean;
}
