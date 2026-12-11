import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type {
  EditContext,
  LlmAdapter,
  ProposedFileEdit,
} from './types';

const HEADLINE_FILE = 'src/app/app.ts';
const STYLE_FILE = 'src/app/app.css';

/**
 * Deterministic local adapter for MVP demos — no LLM secrets required.
 *
 * Heuristics (first match wins):
 * 1. Message like `set headline to "…"` / `change headline to …` → rewrite headline string.
 * 2. Selection on `#hero-headline` / `.demo__headline` → same, using message as new text when quoted/plain.
 * 3. Selection on a CTA / "button" / contrast keywords → bump primary button contrast in CSS.
 * 4. Fallback → append a visible marker to the headline so HMR always shows a change.
 */
export function createMockAdapter(): LlmAdapter {
  return {
    id: 'mock',
    async proposeEdits(ctx: EditContext): Promise<ProposedFileEdit[]> {
      const headlinePath = join(ctx.worktreePath, HEADLINE_FILE);
      const stylePath = join(ctx.worktreePath, STYLE_FILE);

      if (!existsSync(headlinePath)) {
        throw new Error(
          `Mock adapter expected ${HEADLINE_FILE} under ${ctx.worktreePath}`,
        );
      }

      const cssPath = ctx.selected?.path.cssPath ?? '';
      const tag = (ctx.selected?.path.tagName ?? '').toLowerCase();
      const msg = ctx.message.trim();

      const headlineMatch = msg.match(
        /(?:set|change|update|rename)\s+(?:the\s+)?headline\s+to\s+["“]?(.+?)["”]?$/i,
      );
      const quoted = msg.match(/^["“](.+)["”]$/);

      const targetsHeadline =
        Boolean(headlineMatch) ||
        /hero-headline|demo__headline/i.test(cssPath) ||
        (tag === 'h1' && /headline|title|text/i.test(msg));

      const targetsButton =
        /cta-primary|demo__btn|button/i.test(cssPath) ||
        tag === 'button' ||
        /button|cta|contrast|primary/i.test(msg);

      if (targetsHeadline || (!targetsButton && (headlineMatch || quoted))) {
        const nextText =
          headlineMatch?.[1]?.trim() ||
          quoted?.[1]?.trim() ||
          stripInstructionNoise(msg) ||
          `Edited via chat · ${shortStamp()}`;
        return [rewriteHeadline(headlinePath, nextText)];
      }

      if (targetsButton && existsSync(stylePath)) {
        return [bumpPrimaryContrast(stylePath)];
      }

      // Always produce a visible HMR-friendly edit for demos.
      const fallback = stripInstructionNoise(msg) || `Agent edit · ${shortStamp()}`;
      return [rewriteHeadline(headlinePath, fallback)];
    },
  };
}

function rewriteHeadline(
  absolutePath: string,
  nextText: string,
): ProposedFileEdit {
  const original = readFileSync(absolutePath, 'utf8');
  const escaped = nextText.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  const replaced = original.replace(
    /protected readonly headline = '([^']*)';/,
    `protected readonly headline = '${escaped}';`,
  );
  if (replaced === original) {
    throw new Error(
      `Mock adapter could not find headline assignment in ${HEADLINE_FILE}`,
    );
  }
  return {
    path: HEADLINE_FILE,
    content: replaced,
    summary: `Set headline to “${nextText}”`,
  };
}

function bumpPrimaryContrast(absolutePath: string): ProposedFileEdit {
  const original = readFileSync(absolutePath, 'utf8');
  let next = original;
  if (next.includes('/* wuk-agent:contrast */')) {
    next = next.replace(
      /\.demo__btn--primary \{[\s\S]*?\}/,
      `.demo__btn--primary {
  /* wuk-agent:contrast */
  background: #0f6b45;
  border-color: #0a4d32;
  color: #f4fff8;
}`,
    );
  } else {
    next = next.replace(
      /\.demo__btn--primary \{[\s\S]*?\}/,
      `.demo__btn--primary {
  /* wuk-agent:contrast */
  background: #0f6b45;
  border-color: #0a4d32;
  color: #f4fff8;
}`,
    );
  }
  if (next === original) {
    throw new Error(
      `Mock adapter could not find .demo__btn--primary in ${STYLE_FILE}`,
    );
  }
  return {
    path: STYLE_FILE,
    content: next,
    summary: 'Increase primary button contrast',
  };
}

function stripInstructionNoise(message: string): string {
  return message
    .replace(
      /^(please\s+)?(set|change|update|make|edit)\s+(the\s+)?/i,
      '',
    )
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
}

function shortStamp(): string {
  return new Date().toISOString().slice(11, 19);
}
