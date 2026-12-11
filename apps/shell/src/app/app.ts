import {
  afterNextRender,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  Injector,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import type { ReadonlyComment, SelectPayload } from '@wuk-design/design-sdk';
import {
  addComment,
  createMergeRequest,
  createNewDesignBranch,
  createPreviewSession,
  DEFAULT_PREVIEW_REPO,
  fetchAgentState,
  fetchComments,
  fetchHealth,
  PREVIEW_HOST,
  runAgentEdit,
  switchDesignBranch,
  type DesignBranchInfo,
  type DraftChange,
  type SessionComment,
} from './preview-host.api';

interface ChatBubble {
  text: string;
  system: boolean;
}

/** Shell ↔ preview-host connection lifecycle for the embed stage. */
export type PreviewPhase =
  | 'idle'
  | 'connecting'
  | 'ready'
  | 'host_unreachable'
  | 'session_error';

/**
 * WUK Design shell.
 * - Embeds live preview iframe (preview-host → ng serve / HMR)
 * - Overlay sidebar: design branches + switch + draft history (not a dashboard column)
 * - Chat → single Design Agent (edits worktree; branch on first edit; no push)
 * - Create MR: push active design branch then open MR (explicit button only)
 * - Readonly DOM comments: list/add in overlay; markers via design-sdk in preview
 */
@Component({
  selector: 'wuk-root',
  imports: [],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly injector = inject(Injector);
  private readonly previewFrame =
    viewChild<ElementRef<HTMLIFrameElement>>('previewFrame');
  private readonly messagesEl =
    viewChild<ElementRef<HTMLElement>>('messagesEl');

  private healthTimer: ReturnType<typeof setInterval> | null = null;

  protected readonly branches = signal<DesignBranchInfo[]>([]);
  protected readonly history = signal<DraftChange[]>([]);
  protected readonly comments = signal<SessionComment[]>([]);
  protected readonly sessionId = signal<string | null>(null);
  protected readonly activeBranch = signal<string | null>(null);
  protected readonly lastMrUrl = signal<string | null>(null);

  protected readonly previewUrl = signal<string | null>(null);
  protected readonly safePreviewUrl = signal<SafeResourceUrl | null>(null);
  protected readonly previewPhase = signal<PreviewPhase>('idle');
  protected readonly previewError = signal<string | null>(null);
  protected readonly attaching = signal(false);
  protected readonly mrEnabled = signal(false);
  protected readonly selectMode = signal(false);
  protected readonly selected = signal<SelectPayload | null>(null);
  protected readonly sending = signal(false);
  protected readonly creatingMr = signal(false);
  protected readonly switchingBranch = signal(false);
  protected readonly creatingBranch = signal(false);
  protected readonly refreshing = signal(false);
  protected readonly addingComment = signal(false);
  /** Overlay drawer over the preview (MVP §6) — not a permanent dashboard column. */
  protected readonly sidebarOpen = signal(false);
  protected readonly expandedHistoryId = signal<string | null>(null);
  protected readonly messages = signal<ChatBubble[]>([
    {
      text: 'WUK Design embeds your app’s live preview. Describe a UI change and Send — one Design Agent edits the worktree; the first edit creates a local design branch. Use Select to target a DOM node. Open Branches for design branches, draft history, and readonly comments. Create MR pushes and opens the merge request — review stays in the repo.',
      system: true,
    },
  ]);
  protected chatDraft = '';
  protected commentDraft = '';

  ngOnInit(): void {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; payload?: SelectPayload; version?: string }
        | undefined;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'wuk:ready') {
        this.appendSystem(
          `Preview SDK ready${data.version ? ` (v${data.version})` : ''}.`,
        );
        if (this.selectMode()) {
          this.postToPreview({ type: 'wuk:select-mode', enabled: true });
        }
        this.syncCommentsToPreview();
      }
      if (data.type === 'wuk:select' && data.payload) {
        this.selected.set(data.payload);
        const path = data.payload.path.cssPath;
        this.appendSystem(`Selected: ${path}`);
      }
    };
    const onKeydown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && this.sidebarOpen()) {
        this.closeSidebar();
      }
    };
    window.addEventListener('message', onMessage);
    window.addEventListener('keydown', onKeydown);
    this.destroyRef.onDestroy(() => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onKeydown);
      this.stopHealthWatch();
    });

    void this.attachPreview();
  }

  protected isPreviewReady(): boolean {
    return this.previewPhase() === 'ready' && !!this.sessionId();
  }

  protected previewStatusLabel(): string {
    switch (this.previewPhase()) {
      case 'connecting':
        return 'Connecting';
      case 'ready':
        return 'Live';
      case 'host_unreachable':
        return 'Disconnected';
      case 'session_error':
        return 'Session error';
      default:
        return 'Idle';
    }
  }

  protected previewStatusTitle(): string {
    switch (this.previewPhase()) {
      case 'connecting':
        return `Starting session via ${PREVIEW_HOST}`;
      case 'ready':
        return 'preview-host session running with HMR';
      case 'host_unreachable':
        return 'preview-host is unreachable';
      case 'session_error':
        return this.previewError() ?? 'Preview session failed';
      default:
        return 'No live preview session';
    }
  }

  protected previewUrlLabel(): string {
    const url = this.previewUrl();
    if (url) return url;
    switch (this.previewPhase()) {
      case 'connecting':
        return 'Starting ng serve…';
      case 'host_unreachable':
        return 'preview-host unreachable';
      case 'session_error':
        return 'Session failed';
      default:
        return 'No session attached';
    }
  }

  protected attachActionLabel(): string {
    if (this.attaching()) return 'Connecting…';
    if (this.previewPhase() === 'host_unreachable') return 'Reconnect';
    if (this.previewPhase() === 'session_error') return 'Retry session';
    if (this.previewPhase() === 'ready') return 'Reconnect';
    return 'Connect preview';
  }

  protected toggleSidebar(): void {
    this.sidebarOpen.update((open) => !open);
  }

  protected openSidebar(): void {
    this.sidebarOpen.set(true);
  }

  protected closeSidebar(): void {
    this.sidebarOpen.set(false);
  }

  protected async attachPreview(): Promise<void> {
    if (this.attaching()) return;

    this.attaching.set(true);
    this.previewPhase.set('connecting');
    this.previewError.set(null);
    this.mrEnabled.set(false);
    this.stopHealthWatch();
    // Clear stale iframe while reconnecting so the loading state is visible.
    this.safePreviewUrl.set(null);
    this.previewUrl.set(null);

    this.appendSystem(`Connecting to preview-host at ${PREVIEW_HOST}…`);
    try {
      const ok = await fetchHealth();
      if (!ok) {
        this.setHostUnreachable(
          `Cannot reach preview-host at ${PREVIEW_HOST}.`,
        );
        return;
      }

      this.appendSystem(
        `Starting live preview for ${DEFAULT_PREVIEW_REPO} (ng serve / HMR)…`,
      );
      const session = await createPreviewSession(DEFAULT_PREVIEW_REPO);
      if (!session?.previewUrl || session.status !== 'running') {
        const detail =
          session?.error ??
          (session?.status
            ? `Session status: ${session.status}`
            : 'Failed to create preview session.');
        this.setSessionError(detail);
        return;
      }

      this.sessionId.set(session.id);
      this.previewUrl.set(session.previewUrl);
      this.safePreviewUrl.set(
        this.sanitizer.bypassSecurityTrustResourceUrl(session.previewUrl),
      );
      this.previewPhase.set('ready');
      this.previewError.set(null);
      await this.hydrateAgentState(session.id, session.branch);
      await this.hydrateComments(session.id);
      this.startHealthWatch();
      this.appendSystem(
        `Session ${session.id.slice(0, 8)}… live at ${session.previewUrl}` +
          (session.worktreePath ? ` (${session.worktreePath})` : '') +
          '. Design Agent edits this worktree; HMR refreshes the iframe. Open Branches for the overlay.',
      );
      this.mrEnabled.set(true);
    } finally {
      this.attaching.set(false);
    }
  }

  private setHostUnreachable(message: string): void {
    this.previewPhase.set('host_unreachable');
    this.previewError.set(message);
    this.mrEnabled.set(false);
    this.safePreviewUrl.set(null);
    this.previewUrl.set(null);
    this.selectMode.set(false);
    this.appendSystem(message);
  }

  private setSessionError(message: string): void {
    this.previewPhase.set('session_error');
    this.previewError.set(message);
    this.mrEnabled.set(false);
    this.safePreviewUrl.set(null);
    this.previewUrl.set(null);
    this.appendSystem(`Preview session failed: ${message}`);
  }

  private startHealthWatch(): void {
    this.stopHealthWatch();
    this.healthTimer = setInterval(() => {
      void this.checkHostHealth();
    }, 8000);
  }

  private stopHealthWatch(): void {
    if (this.healthTimer) {
      clearInterval(this.healthTimer);
      this.healthTimer = null;
    }
  }

  private async checkHostHealth(): Promise<void> {
    if (this.previewPhase() !== 'ready' || this.attaching()) return;
    const ok = await fetchHealth();
    if (!ok) {
      this.stopHealthWatch();
      this.setHostUnreachable(
        'Lost connection to preview-host. Live preview is paused until you reconnect.',
      );
    }
  }

  private async hydrateAgentState(
    sessionId: string,
    fallbackBranch?: string,
  ): Promise<void> {
    const agent = await fetchAgentState(sessionId);
    if (agent) {
      this.applyAgentSnapshot(agent, fallbackBranch);
      return;
    }
    if (fallbackBranch) {
      this.activeBranch.set(fallbackBranch);
      this.branches.set([
        { name: fallbackBranch, active: true, draft: true },
      ]);
    } else {
      this.activeBranch.set(null);
      this.branches.set([]);
      this.history.set([]);
    }
  }

  protected toggleSelectMode(): void {
    if (!this.isPreviewReady()) return;
    const next = !this.selectMode();
    this.selectMode.set(next);
    this.postToPreview({ type: 'wuk:select-mode', enabled: next });
    this.appendSystem(
      next
        ? 'Select on — hover to highlight, click to target a DOM node in the live preview.'
        : 'Select off.',
    );
  }

  protected clearSelection(): void {
    this.selected.set(null);
  }

  protected async selectBranch(branch: DesignBranchInfo): Promise<void> {
    if (branch.active || this.switchingBranch()) return;
    const sessionId = this.sessionId();
    if (!sessionId) {
      this.appendSystem('No preview session — connect preview first.');
      return;
    }

    this.switchingBranch.set(true);
    try {
      const result = await switchDesignBranch(sessionId, branch.name);
      if (result.error) {
        this.appendSystem(result.reply || result.error);
        return;
      }
      if (result.agent) {
        this.applyAgentSnapshot(result.agent);
      } else {
        this.activeBranch.set(result.branch);
      }
      this.expandedHistoryId.set(null);
      await this.hydrateComments(sessionId);
      this.appendSystem(result.reply);
    } finally {
      this.switchingBranch.set(false);
    }
  }

  protected async createNewBranch(): Promise<void> {
    const sessionId = this.sessionId();
    if (!sessionId || this.creatingBranch()) return;

    this.creatingBranch.set(true);
    try {
      const result = await createNewDesignBranch(sessionId);
      if (result.error) {
        this.appendSystem(result.reply || result.error);
        return;
      }
      if (result.agent) {
        this.applyAgentSnapshot(result.agent);
      } else {
        this.activeBranch.set(result.branch);
      }
      this.expandedHistoryId.set(null);
      await this.hydrateComments(sessionId);
      this.appendSystem(result.reply);
    } finally {
      this.creatingBranch.set(false);
    }
  }

  protected async refreshAgentState(): Promise<void> {
    const sessionId = this.sessionId();
    if (!sessionId || this.refreshing()) return;
    this.refreshing.set(true);
    try {
      await this.hydrateAgentState(sessionId);
      await this.hydrateComments(sessionId);
      this.appendSystem('Refreshed branches and history from preview-host.');
    } finally {
      this.refreshing.set(false);
    }
  }

  protected toggleHistoryItem(id: string): void {
    this.expandedHistoryId.update((current) => (current === id ? null : id));
  }

  protected onCommentInput(event: Event): void {
    this.commentDraft = (event.target as HTMLTextAreaElement).value;
  }

  protected async submitComment(event: Event): Promise<void> {
    event.preventDefault();
    const body = this.commentDraft.trim();
    const selected = this.selected();
    const sessionId = this.sessionId();
    if (!body || !selected || !sessionId || this.addingComment()) return;

    this.addingComment.set(true);
    try {
      const result = await addComment(sessionId, {
        body,
        path: selected.path,
        author: 'designer',
      });
      if (result.error) {
        this.appendSystem(result.error);
        return;
      }
      this.comments.set(result.comments);
      this.commentDraft = '';
      this.syncCommentsToPreview(result.comments);
      this.appendSystem(
        `Comment added on ${selected.path.tagName ?? 'node'} (${result.comments.length} on branch).`,
      );
    } finally {
      this.addingComment.set(false);
    }
  }

  protected commentPathLabel(comment: SessionComment): string {
    const tag = comment.path.tagName ?? 'node';
    const snippet = comment.path.textSnippet?.trim();
    if (snippet) {
      const short =
        snippet.length > 24 ? `${snippet.slice(0, 24)}…` : snippet;
      return `${tag}: “${short}”`;
    }
    return comment.path.cssPath;
  }

  protected async createMr(): Promise<void> {
    const sessionId = this.sessionId();
    if (!sessionId) {
      this.appendSystem('No preview session — connect preview first.');
      return;
    }
    if (!this.activeBranch()) {
      this.appendSystem(
        'No design branch yet — send a chat edit first, then Create MR.',
      );
      return;
    }
    if (this.creatingMr()) return;

    this.creatingMr.set(true);
    this.appendSystem(
      `Create MR: pushing \`${this.activeBranch()}\` then opening merge request…`,
    );
    try {
      const result = await createMergeRequest(sessionId);
      if (result.error) {
        this.appendSystem(result.reply || result.error);
        return;
      }
      if (result.agent) {
        this.applyAgentSnapshot(result.agent);
      }
      if (result.mrUrl) {
        this.lastMrUrl.set(result.mrUrl);
      }
      this.appendSystem(result.reply);
      if (result.mrUrl && result.pushed) {
        window.open(result.mrUrl, '_blank', 'noopener,noreferrer');
      }
    } finally {
      this.creatingMr.set(false);
    }
  }

  protected async sendChat(event: Event): Promise<void> {
    event.preventDefault();
    const text = this.chatDraft.trim();
    if (!text || this.sending()) return;

    const sessionId = this.sessionId();
    if (!sessionId) {
      this.appendSystem('No preview session — connect preview first.');
      return;
    }

    this.messages.update((list) => [...list, { text, system: false }]);
    this.chatDraft = '';
    this.scrollChatToBottom();
    this.sending.set(true);

    try {
      const result = await runAgentEdit(sessionId, text, this.selected());
      if (!result || result.error) {
        this.appendSystem(
          result?.reply || result?.error || 'Design Agent edit failed.',
        );
        return;
      }

      if (result.agent) {
        this.applyAgentSnapshot(result.agent);
      } else {
        this.applyAgentState(result.branch, result.history);
      }
      // New drafts invalidate the previous MR link until Create MR runs again.
      const active = this.branches().find((b) => b.active);
      if (!active?.mrUrl) {
        this.lastMrUrl.set(null);
      }
      // First edit may migrate session-scoped comments onto the new branch.
      if (result.branchCreated) {
        await this.hydrateComments(sessionId);
      }
      this.appendSystem(result.reply);
      if (result.change?.files?.length) {
        const files = result.change.files
          .map((f) => `${f.path} (${f.summary})`)
          .join(', ');
        this.appendSystem(`Files: ${files}`);
      }
    } finally {
      this.sending.set(false);
    }
  }

  protected onChatInput(event: Event): void {
    this.chatDraft = (event.target as HTMLTextAreaElement).value;
  }

  protected selectionLabel(): string {
    const sel = this.selected();
    if (!sel) return '';
    const tag = sel.path.tagName ?? 'node';
    const snippet = sel.path.textSnippet?.trim();
    if (snippet) {
      const short =
        snippet.length > 28 ? `${snippet.slice(0, 28)}…` : snippet;
      return `${tag}: “${short}”`;
    }
    return tag;
  }

  protected historyLabel(change: DraftChange): string {
    return change.summary || change.message;
  }

  protected historyTimeLabel(change: DraftChange): string {
    const ts = Date.parse(change.createdAt);
    if (Number.isNaN(ts)) return '';
    const deltaSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
    if (deltaSec < 60) return `${deltaSec}s ago`;
    if (deltaSec < 3600) return `${Math.round(deltaSec / 60)}m ago`;
    if (deltaSec < 86400) return `${Math.round(deltaSec / 3600)}h ago`;
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  protected historyShaLabel(change: DraftChange): string | null {
    if (!change.commitSha) return null;
    return change.commitSha.slice(0, 7);
  }

  protected branchMetaLabel(branch: DesignBranchInfo): string {
    if (branch.mrUrl) return 'mr';
    if (branch.pushed) return 'pushed';
    if (branch.draft) return 'local';
    return '';
  }

  private applyAgentSnapshot(
    agent: {
      branch: string | null;
      history: DraftChange[];
      branches: DesignBranchInfo[];
    },
    fallbackBranch?: string,
  ): void {
    const branch = agent.branch ?? fallbackBranch ?? null;
    this.activeBranch.set(branch);
    this.history.set(agent.history ?? []);
    if (agent.branches?.length) {
      this.branches.set(agent.branches);
    } else if (branch) {
      this.branches.set([{ name: branch, active: true, draft: true }]);
    } else {
      this.branches.set([]);
    }
    const activeMeta = agent.branches?.find((b) => b.active && b.mrUrl);
    if (activeMeta?.mrUrl) {
      this.lastMrUrl.set(activeMeta.mrUrl);
    }
  }

  private applyAgentState(branch: string, history: DraftChange[]): void {
    this.applyAgentSnapshot({
      branch,
      history,
      branches: [{ name: branch, active: true, draft: true }],
    });
  }

  private async hydrateComments(sessionId: string): Promise<void> {
    const result = await fetchComments(sessionId);
    if (result.error) {
      this.appendSystem(`Comments load failed: ${result.error}`);
      return;
    }
    this.comments.set(result.comments);
    this.syncCommentsToPreview(result.comments);
  }

  private syncCommentsToPreview(list?: ReadonlyComment[]): void {
    const comments = list ?? this.comments();
    this.postToPreview({ type: 'wuk:comments', comments });
  }

  private postToPreview(message: {
    type: string;
    enabled?: boolean;
    comments?: ReadonlyComment[];
  }): void {
    const frame = this.previewFrame()?.nativeElement;
    frame?.contentWindow?.postMessage(message, '*');
  }

  private appendSystem(text: string): void {
    this.messages.update((list) => [...list, { text, system: true }]);
    this.scrollChatToBottom();
  }

  private scrollChatToBottom(): void {
    afterNextRender(
      () => {
        const el = this.messagesEl()?.nativeElement;
        if (el) el.scrollTop = el.scrollHeight;
      },
      { injector: this.injector },
    );
  }
}
