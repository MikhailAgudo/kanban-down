export interface FakeAppOptions {
  /** Obsidian's "Indent using tabs" editor setting. */
  useTab?: boolean;
}

/** A minimal stand-in for Obsidian's `app`, for code that is handed one. */
export function createFakeApp({ useTab = false }: FakeAppOptions = {}) {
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
  return app;
}
