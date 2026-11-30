import './styles/shell.css';
import { createPreviewSession, fetchHealth, PREVIEW_HOST } from './api';

/**
 * WUK Design shell scaffold.
 * - Embeds live preview iframe
 * - Sidebar overlay: branches + history placeholders
 * - Chat panel placeholder (Design Agent TBD)
 * - Create MR button placeholder (push only pre-MR)
 */

const PLACEHOLDER_BRANCHES = [
  { name: 'design/hero-spacing', active: true },
  { name: 'design/sidebar-density', active: false },
];

const PLACEHOLDER_HISTORY = [
  'Adjust hero padding (local draft)',
  'Tweak button contrast (local draft)',
];

function render() {
  const app = document.querySelector('#app');
  if (!app) return;

  app.innerHTML = `
    <div class="shell">
      <header class="shell__topbar">
        <div class="brand">
          <span class="brand__name">WUK Design</span>
          <span class="brand__tag">live preview</span>
        </div>
        <div class="topbar__actions">
          <button type="button" class="btn" id="btn-select" title="Toggle DOM select in preview">
            Select
          </button>
          <button type="button" class="btn" id="btn-attach" title="Ask preview-host for a session">
            Attach preview
          </button>
          <button
            type="button"
            class="btn btn--primary"
            id="btn-mr"
            disabled
            title="Push drafts + open MR — not implemented yet"
          >
            Create MR
          </button>
        </div>
      </header>

      <aside class="sidebar" aria-label="Design branches">
        <h2 class="panel__title">Branches</h2>
        <ul class="branch-list">
          ${PLACEHOLDER_BRANCHES.map(
            (b) =>
              `<li class="branch-item${b.active ? ' is-active' : ''}">${b.name}</li>`,
          ).join('')}
        </ul>
        <h2 class="panel__title" style="margin-top:1.25rem">History</h2>
        <ul class="history-list">
          ${PLACEHOLDER_HISTORY.map(
            (h) => `<li class="history-item">${h}</li>`,
          ).join('')}
        </ul>
        <p class="chat__hint" style="margin-top:1rem">
          Drafts stay off-remote until Create MR. Branch is created on first edit.
        </p>
      </aside>

      <main class="preview-stage">
        <div class="preview-stage__chrome">
          <span>Preview</span>
          <span class="preview-stage__url" id="preview-url">No session attached</span>
        </div>
        <div class="overlay-badge">overlay chrome</div>
        <div class="preview-empty" id="preview-empty">
          <div>
            <h2>Embed live UI</h2>
            <p>
              Start <code>preview-host</code>, then Attach preview. The shell wraps
              the app iframe — it does not own app business logic.
            </p>
          </div>
        </div>
        <iframe
          class="preview-frame"
          id="preview-frame"
          title="App live preview"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
          hidden
        ></iframe>
      </main>

      <aside class="chat" aria-label="Design chat">
        <h2 class="panel__title">Chat</h2>
        <div class="chat__messages" id="chat-messages">
          <div class="chat__bubble chat__bubble--system">
            Design Agent not wired yet. Describe UI changes here; select a DOM node
            in the preview to target edits (SDK bridge).
          </div>
        </div>
        <form class="chat__composer" id="chat-form">
          <textarea
            id="chat-input"
            placeholder="e.g. Increase the hero headline size…"
            aria-label="Chat message"
          ></textarea>
          <button type="submit" class="btn btn--primary" disabled title="Agent TBD">
            Send
          </button>
          <p class="chat__hint">TODO: route messages to the single Design Agent.</p>
        </form>
      </aside>
    </div>
  `;

  wireEvents();
}

function appendSystem(text: string) {
  const box = document.querySelector('#chat-messages');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'chat__bubble chat__bubble--system';
  el.textContent = text;
  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
}

function setPreviewUrl(url: string | null) {
  const label = document.querySelector('#preview-url');
  const empty = document.querySelector<HTMLElement>('#preview-empty');
  const frame = document.querySelector<HTMLIFrameElement>('#preview-frame');
  if (!label || !empty || !frame) return;

  if (!url) {
    label.textContent = 'No session attached';
    empty.hidden = false;
    frame.hidden = true;
    frame.removeAttribute('src');
    return;
  }

  label.textContent = url;
  empty.hidden = true;
  frame.hidden = false;
  frame.src = url;
}

function wireEvents() {
  const mrBtn = document.querySelector<HTMLButtonElement>('#btn-mr');
  mrBtn?.addEventListener('click', () => {
    // TODO: push local drafts, then open MR against the app repo
    appendSystem('Create MR is a placeholder — push happens only immediately before MR.');
  });

  document.querySelector('#btn-select')?.addEventListener('click', () => {
    const frame = document.querySelector<HTMLIFrameElement>('#preview-frame');
    frame?.contentWindow?.postMessage({ type: 'wuk:select-mode', enabled: true }, '*');
    appendSystem('Select mode requested on preview (requires design-sdk in the app).');
  });

  document.querySelector('#btn-attach')?.addEventListener('click', async () => {
    appendSystem(`Checking preview-host at ${PREVIEW_HOST}…`);
    const ok = await fetchHealth();
    if (!ok) {
      appendSystem('preview-host unreachable. Run `npm run dev:preview-host`.');
      return;
    }
    const session = await createPreviewSession('local://pilot-app');
    if (!session?.previewUrl) {
      appendSystem('Failed to create preview session.');
      return;
    }
    setPreviewUrl(session.previewUrl);
    appendSystem(
      `Session ${session.id.slice(0, 8)}… status=${session.status}. ` +
        `URL ${session.previewUrl} (stub until clone + ng serve land).`,
    );
    if (mrBtn) mrBtn.disabled = false;
  });

  document.querySelector('#chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    appendSystem('Chat → Design Agent not implemented in this scaffold.');
  });

  window.addEventListener('message', (event) => {
    const data = event.data as { type?: string; payload?: unknown } | undefined;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'wuk:ready') {
      appendSystem('Preview SDK reported ready.');
    }
    if (data.type === 'wuk:select') {
      appendSystem(`Select received: ${JSON.stringify(data.payload)}`);
    }
  });
}

render();
