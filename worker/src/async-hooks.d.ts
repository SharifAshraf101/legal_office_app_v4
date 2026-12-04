// The Worker runs with nodejs_compat (wrangler.v4.toml), which provides
// AsyncLocalStorage; the project has no @types/node, so the one class used
// (worker/src/usage.ts) is declared here.
declare module 'node:async_hooks' {
  export class AsyncLocalStorage<T> {
    run<R>(store: T, callback: () => R): R;
    getStore(): T | undefined;
  }
}
