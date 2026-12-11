export type {
  PushAndCreateMrRequest,
  PushAndCreateMrResult,
  RemoteAdapter,
} from './types';
export { resolveRemoteAdapter } from './resolve';
export { createGithubRemoteAdapter, resolveDefaultBaseBranch } from './github-adapter';
export { createMockRemoteAdapter } from './mock-adapter';
