# CLAUDE.md - AI Agent Reference for FMSort

Refer to [AGENT_HANDOFF.md](file:///Users/err/Documents/fmsort/AGENT_HANDOFF.md) for the exhaustive architecture guide, domain model definitions, and recent implementation history.

## Quick Summary

- **App**: FMSort — High-density, dark-themed music library organizer, crate workspace, and Deezer-powered player.
- **Stack**: React 19 + TypeScript 5.7 + Vite 6 + Tailwind/custom CSS (Studio Dark Glass) + Bun + SQLite.
- **Dual Storage**: Changes to schemas must be reflected in both Bun SQLite (`server/db.ts` + `server/migrations/`) AND IndexedDB (`src/storage/clientStorage.ts` + `src/storage/defaultSeed.ts`).

## Critical Rules

1. **Category Scope**: The `category` feature sections folders/crates in navigation. It must ONLY appear in the Library Drawer and selector components (`FolderPickerDropdown.tsx`, `HybridSearchModal.tsx` destination picker, Workspace Crate Picker). Never add category columns or headers to the main track table.
2. **System Items (no System folder)**: There is no 'System' folder anymore. System items (currently Recently Played, `SYSTEM_RECENTLY_PLAYED_ID`) are listed in `SYSTEM_ITEM_IDS` (`src/types.ts`) and rendered in a fixed strip at the top of the Library Drawer, above pinned folders, uncategorized folders, and categories (Discord-style). They cannot be dragged, pinned, categorized, renamed, or deleted. Use `isSystemNode(id)` for guards.
3. **Categories are user-created only**: no built-in defaults. Folders without a category render bare above the category sections. Categories can be renamed (double-click header / pencil) and deleted (trash; folders are kept and become uncategorized). Only root folders are sectioned; categorizing a nested folder lifts it to the root.
4. **Recently Played is an append-only log**: `server/recentlyPlayed.ts` merges each Deezer history window into the stored log. Never delete/replace rows on sync; replays are separate rows. `tracks.played_at` (migration 005): NULL = legacy pre-005 row, 0 = no Deezer timestamp, >0 = unix seconds.
5. **Build & Verify**: Always test changes with `npm run build` (`vite build`).
6. **TypeScript Strictness**: `verbatimModuleSyntax: true` and `noUncheckedIndexedAccess: true` are enabled. Always use explicit type imports and verify array access before dereferencing.

## Common Commands

```bash
npm run build         # Build production frontend (Vite)
bun run dev:server    # Backend server with hot reload
bun run dev:client    # Vite frontend dev server
bun run migrate       # Run database migrations
```
