import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface DesignConfigPreview {
  command: string;
  port?: number;
  readyUrl?: string;
  cwd?: string;
}

export interface DesignConfigAgent {
  sourceRoots?: string[];
  styleRoots?: string[];
  uiKit?: string;
}

export interface DesignConfig {
  name?: string;
  framework?: string;
  preview: DesignConfigPreview;
  agent?: DesignConfigAgent;
}

const CONFIG_NAMES = [
  'design.config.json',
  'design.config',
  'design.config.js',
] as const;

/**
 * Load design.config from an application path.
 * Presence of this file is locked for MVP; schema may still evolve.
 */
export function loadDesignConfig(appPath: string): DesignConfig {
  for (const name of CONFIG_NAMES) {
    const full = join(appPath, name);
    if (!existsSync(full)) continue;
    if (name.endsWith('.js')) {
      throw new Error(
        `JS design.config (${name}) is not supported yet; use design.config.json`,
      );
    }
    const raw = readFileSync(full, 'utf8');
    const parsed = JSON.parse(raw) as DesignConfig;
    if (!parsed?.preview?.command) {
      throw new Error(`${full} is missing required preview.command`);
    }
    return parsed;
  }
  throw new Error(
    `No design.config found under ${appPath} (looked for ${CONFIG_NAMES.join(', ')})`,
  );
}

/** Apply allocated port into the serve command string. */
export function applyPortToCommand(command: string, port: number): string {
  let next = command.replace(/\{\{\s*port\s*\}\}/gi, String(port));
  if (/--port(\s+|=)\S+/i.test(next)) {
    next = next.replace(/--port(\s+|=)\S+/gi, `--port ${port}`);
  } else {
    next = `${next.trim()} --port ${port}`;
  }
  return next;
}
