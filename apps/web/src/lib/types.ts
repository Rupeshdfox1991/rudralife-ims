// Compatibility shim — the real type definitions live in @rudralife/shared
// so the API and the web app see the same shape over the wire. The existing
// `@/lib/types` imports across the codebase keep working through this re-export.
export * from '@rudralife/shared'
