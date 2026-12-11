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
import type { SelectPayload } from '@wuk-design/design-sdk';
import {
  createPreviewSession,
  DEFAULT_PREVIEW_REPO,
  fetchHealth,
  PREVIEW_HOST,
} from './preview-host.api';

interface ChatBubble {
  text: string;
  system: boolean;
}

/** Stub payload the Design Agent will consume later. */
export interface ChatOutboundStub {
  text: string;
  selected?: SelectPayload | null;
  sentAt: string;
}

/**
 * WUK Design shell scaffold.
 * - Embeds live preview iframe
 * - Sidebar overlay: branches + history placeholders
 * - Chat panel with DOM-select context chip
 * - Create MR button placeholder (push only pre-MR)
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

  protected readonly branches = [
    { name: 'design/hero-spacing', active: true },
    { name: 'design/sidebar-density', active: false },
  ];

  protected readonly history = [
    'Adjust hero padding (local draft)',
    'Tweak button contrast (local draft)',
  ];

  protected readonly previewUrl = signal<string | null>(null);
  protected readonly safePreviewUrl = signal<SafeResourceUrl | null>(null);
  protected readonly mrEnabled = signal(false);
  protected readonly selectMode = signal(false);
  protected readonly selected = signal<SelectPayload | null>(null);
  protected readonly lastOutbound = signal<ChatOutboundStub | null>(null);
  protected readonly messages = signal<ChatBubble[]>([
    {
      text: 'Design Agent not wired yet. Turn on Select, click a node in the preview, then send a message — selection is included in the outbound stub.',
      system: true,
    },
  ]);
  protected chatDraft = '';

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
        // Re-assert select mode if the iframe reloaded while select was on.
        if (this.selectMode()) {
          this.postToPreview({ type: 'wuk:select-mode', enabled: true });
        }
      }
      if (data.type === 'wuk:select' && data.payload) {
        this.selected.set(data.payload);
        const path = data.payload.path.cssPath;
        this.appendSystem(`Selected: ${path}`);
      }
    };
    window.addEventListener('message', onMessage);
    this.destroyRef.onDestroy(() =>
      window.removeEventListener('message', onMessage),
    );

    void this.attachPreview();
  }

  protected async attachPreview(): Promise<void> {
    this.appendSystem(`Checking preview-host at ${PREVIEW_HOST}…`);
    const ok = await fetchHealth();
    if (!ok) {
      this.appendSystem(
        'preview-host unreachable. Run `npm run dev:preview-host` (or `npx nx serve preview-host`).',
      );
      return;
    }
    this.appendSystem(
      `Starting live preview for ${DEFAULT_PREVIEW_REPO} (ng serve / HMR)…`,
    );
    const session = await createPreviewSession(DEFAULT_PREVIEW_REPO);
    if (!session?.previewUrl || session.status !== 'running') {
      this.appendSystem(
        session?.error
          ? `Failed to create preview session: ${session.error}`
          : 'Failed to create preview session.',
      );
      return;
    }
    this.previewUrl.set(session.previewUrl);
    this.safePreviewUrl.set(
      this.sanitizer.bypassSecurityTrustResourceUrl(session.previewUrl),
    );
    this.appendSystem(
      `Session ${session.id.slice(0, 8)}… ${session.status} at ${session.previewUrl}` +
        (session.worktreePath ? ` (${session.worktreePath})` : '') +
        '. Edit the fixture and save to verify HMR.',
    );
    this.mrEnabled.set(true);
  }

  protected toggleSelectMode(): void {
    const next = !this.selectMode();
    this.selectMode.set(next);
    this.postToPreview({ type: 'wuk:select-mode', enabled: next });
    this.appendSystem(
      next
        ? 'Select mode on — hover to highlight, click to target a DOM node.'
        : 'Select mode off.',
    );
  }

  protected clearSelection(): void {
    this.selected.set(null);
  }

  protected createMr(): void {
    // TODO: push local drafts, then open MR against the app repo
    this.appendSystem(
      'Create MR is a placeholder — push happens only immediately before MR.',
    );
  }

  protected sendChat(event: Event): void {
    event.preventDefault();
    const text = this.chatDraft.trim();
    if (!text) return;

    const payload: ChatOutboundStub = {
      text,
      selected: this.selected(),
      sentAt: new Date().toISOString(),
    };
    this.lastOutbound.set(payload);

    this.messages.update((list) => [
      ...list,
      { text, system: false },
      {
        text: payload.selected
          ? `Outbound stub → agent: text + selected ${payload.selected.path.cssPath}`
          : 'Outbound stub → agent: text only (no selection).',
        system: true,
      },
    ]);
    this.chatDraft = '';
    this.scrollChatToBottom();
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

  private postToPreview(message: { type: string; enabled?: boolean }): void {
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
