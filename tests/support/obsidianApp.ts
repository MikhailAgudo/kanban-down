import { afterEach } from 'vitest';

export interface FakeAppOptions {
  /** Obsidian's "Indent using tabs" editor setting. */
  useTab?: boolean;
}

/**
 * Installs a minimal `app` on globalThis. Some plugin code still reads the global
 * `app` instead of `this.app`, so tests of that code need one.
 */
export function installFakeApp({ useTab = false }: FakeAppOptions = {}) {
  const config: Record<string, unknown> = { useTab };
  const app = {
    vault: { getConfig: (key: string) => config[key] },
    metadataCache: {
      getFirstLinkpathDest: (): null => null,
      getFileCache: (): null => null,
    },
    internalPlugins: { plugins: {} },
    plugins: { plugins: {}, enabledPlugins: new Set<string>() },
    workspace: {},
  };
  Object.assign(globalThis, { app });
  return app;
}

afterEach(() => {
  delete (globalThis as { app?: unknown }).app;
});
