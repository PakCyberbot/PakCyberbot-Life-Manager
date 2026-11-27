// packages/core/src/api.ts's getApi() reads window.api and only checks `typeof window ===
// 'undefined'` — in a plain Node test environment (no jsdom), `window` is simply never declared,
// which `typeof` handles safely (no ReferenceError), but store tests still need *something* at
// `window.api` before they call a store action. Each store test file assigns its own fake api to
// `window.api` in beforeEach (see tests/fakeApi.ts) — this just guarantees the `window` object
// itself exists first, so that assignment has somewhere to land.
(globalThis as unknown as { window: unknown }).window ??= {};
