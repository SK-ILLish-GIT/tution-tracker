// These tools reset entire schemas. Check every role before opening any connections.
export function requireLocalDatabase(urls: Record<string, string>, database: string) {
  for (const connection of Object.values(urls)) {
    const url = URL.parse(connection);
    if (
      !url ||
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
      url.pathname !== `/${database}` ||
      url.search
    ) {
      throw new Error(`This tool requires the local ${database} database`);
    }
  }
}
