import {
  Component,
  DestroyRef,
  ElementRef,
  inject,
  OnInit,
  signal,
  viewChild,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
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

/**
 * WUK Design shell scaffold.
 * - Embeds live preview iframe
 * - Sidebar overlay: branches + history placeholders
 * - Chat panel placeholder (Design Agent TBD)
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
  private readonly previewFrame =
    viewChild<ElementRef<HTMLIFrameElement>>('previewFrame');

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
  protected readonly messages = signal<ChatBubble[]>([
    {
      text: 'Design Agent not wired yet. Describe UI changes here; select a DOM node in the preview to target edits (SDK bridge).',
      system: true,
    },
  ]);
  protected chatDraft = '';

  ngOnInit(): void {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as
        | { type?: string; payload?: unknown }
        | undefined;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'wuk:ready') {
        this.appendSystem('Preview SDK reported ready.');
      }
      if (data.type === 'wuk:select') {
        this.appendSystem(`Select received: ${JSON.stringify(data.payload)}`);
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

  protected requestSelectMode(): void {
    const frame = this.previewFrame()?.nativeElement;
    frame?.contentWindow?.postMessage(
      { type: 'wuk:select-mode', enabled: true },
      '*',
    );
    this.appendSystem(
      'Select mode requested on preview (requires design-sdk in the app).',
    );
  }

  protected createMr(): void {
    // TODO: push local drafts, then open MR against the app repo
    this.appendSystem(
      'Create MR is a placeholder — push happens only immediately before MR.',
    );
  }

  protected sendChat(event: Event): void {
    event.preventDefault();
    this.appendSystem('Chat → Design Agent not implemented in this scaffold.');
    this.chatDraft = '';
  }

  protected onChatInput(event: Event): void {
    this.chatDraft = (event.target as HTMLTextAreaElement).value;
  }

  private appendSystem(text: string): void {
    this.messages.update((list) => [...list, { text, system: true }]);
  }
}
