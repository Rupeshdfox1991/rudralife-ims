// Compatibility shim — the real perm tables live in @rudralife/shared so the
// API enforces the exact same gates the web shows. Existing `@/lib/rbac` imports
// across the app keep working through this re-export.
export * from '@rudralife/shared/rbac'
