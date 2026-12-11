import type { LlmAdapter } from './types';
import { createMockAdapter } from './mock-adapter';
import { createZaiAdapter, resolveZaiConfig } from './zai-adapter';

/**
 * Resolve the LLM adapter for the Design Agent.
 *
 * - Default / `mock`: deterministic local edits (no secrets) — CI and offline demos.
 * - `zai` / `openai-compatible`: z.ai OpenAI-compatible chat completions.
 *   Requires `ZAI_API_KEY` or `WUK_DESIGN_ZAI_API_KEY`. If the key is missing,
 *   falls back to mock so local/CI without secrets still works.
 *
 * Env: `WUK_DESIGN_LLM_ADAPTER=mock|zai|openai-compatible`
 */
export function resolveLlmAdapter(
  env: NodeJS.ProcessEnv = process.env,
): LlmAdapter {
  const name = (env['WUK_DESIGN_LLM_ADAPTER'] ?? 'mock').toLowerCase();
  switch (name) {
    case 'mock':
      return createMockAdapter();
    case 'zai':
    case 'openai-compatible':
      return resolveZaiOrMock(env, name);
    default:
      console.warn(
        `[design-agent] unknown WUK_DESIGN_LLM_ADAPTER="${name}", falling back to mock`,
      );
      return createMockAdapter();
  }
}

function resolveZaiOrMock(
  env: NodeJS.ProcessEnv,
  requested: string,
): LlmAdapter {
  const config = resolveZaiConfig(env);
  if (!config) {
    console.warn(
      `[design-agent] WUK_DESIGN_LLM_ADAPTER=${requested} but no ZAI_API_KEY / WUK_DESIGN_ZAI_API_KEY; falling back to mock`,
    );
    return createMockAdapter();
  }
  console.log(
    `[design-agent] LLM adapter=zai model=${config.model} base=${config.baseUrl}`,
  );
  return createZaiAdapter(config);
}
