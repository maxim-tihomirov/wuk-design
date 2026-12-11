import type { LlmAdapter } from './types';
import { createMockAdapter } from './mock-adapter';

/**
 * Resolve the LLM adapter for the Design Agent.
 *
 * MVP default is the deterministic mock (no secrets). Set
 * `WUK_DESIGN_LLM_ADAPTER=mock` explicitly, or leave unset.
 * A future real adapter can be selected here when credentials exist
 * (e.g. `openai`, `cursor`) without changing the agent orchestration.
 */
export function resolveLlmAdapter(
  env: NodeJS.ProcessEnv = process.env,
): LlmAdapter {
  const name = (env['WUK_DESIGN_LLM_ADAPTER'] ?? 'mock').toLowerCase();
  switch (name) {
    case 'mock':
      return createMockAdapter();
    default:
      console.warn(
        `[design-agent] unknown WUK_DESIGN_LLM_ADAPTER="${name}", falling back to mock`,
      );
      return createMockAdapter();
  }
}
