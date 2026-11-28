// instrumentation.ts
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { getStore } = await import('./lib/store');
    const { CONFIG } = await import('./lib/config');
    const store = getStore();

    let backend: import('./lib/sheets/backend').SheetsBackend;
    if (CONFIG.SHEETS_BACKEND === 'mock') {
      const { MockSheetsBackend } = await import('./lib/sheets/mock');
      backend = new MockSheetsBackend();
    } else {
      const { GoogleSheetsBackend } = await import('./lib/sheets/google');
      backend = new GoogleSheetsBackend();
    }

    // Boot is non-blocking — retries with backoff if backend fails
    store.boot(backend).catch(console.error);

    // Graceful shutdown: flush write queue up to 10s
    const shutdown = async (signal: string) => {
      console.log(`[store] ${signal} received, flushing queue...`);
      await store.stopLoops(10000);
      console.log('[store] Flush complete, exiting.');
      process.exit(0);
    };

    process.once('SIGTERM', () => shutdown('SIGTERM'));
    process.once('SIGINT', () => shutdown('SIGINT'));
  }
}
