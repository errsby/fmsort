# FMSort - Agent & LLM Developer Handoff Guide

> **Welcome to FMSort!** This document contains everything an incoming AI agent or software engineer needs to know to take over work on this repository without missing a beat.

---

## 1. Project Overview & Philosophy

**FMSort** is a high-density, professional music library organizer, crate manager, and metadata inspector. It combines local SQLite database persistence, Discogs & MusicBrainz metadata scraping, Deezer audio streaming/decryption, and an offline-first IndexedDB client fallback.

- **Design Philosophy**: *"Studio Dark Glass"* — high information density, sleek obsidian surfaces, subtle borders, custom scrollbars, keyboard-driven shortcuts, and DJ/crate organization workflows.
- **Key Tenet**: Clean separation between **library navigation** (drawers, folders, crates, categories) and the **track workspace** (track table, columns, metadata inspection).

---

## 2. Tech Stack & Architecture

| Layer | Technologies | Notes |
| :--- | :--- | :--- |
| **Runtime & Backend** | [Bun](https://bun.sh/) (>= 1.1) | Fast TypeScript execution, native `bun:sqlite` WAL mode. |
| **Frontend Framework**| React 19, TypeScript 5.7, Vite 6 | Fast HMR, production build via `npm run build`. |
| **Icons & UI** | `lucide-react`, `boring-avatars`, Tailwind / Custom CSS | Custom studio dark glass UI classes in `src/index.css`. |
| **Storage (Primary)** | Local SQLite (`data/fmsort.db` or `fmsort.db`) | Sequential migrations in `server/migrations/`. |
| **Storage (Fallback)**| IndexedDB via `src/storage/clientStorage.ts` | Complete client-side parity when running without the Bun server. |
| **Audio & Streaming** | Deezer API + Blowfish CBC chunk decryption | Server-side stream proxy (`/api/stream/:id`) + web audio queue. |

---

## 3. Directory Layout & Key Files

```
fmsort/
├── server/
│   ├── index.ts                   # Bun HTTP server, REST endpoints, Deezer stream proxy
│   ├── db.ts                      # Bun SQLite connection, prepared statements, CRUD queries
│   ├── deezer.ts                  # Deezer API client & Blowfish CBC audio chunk decryption
│   ├── albumSync.ts               # Background album synchronization
│   └── migrations/
│       ├── runner.ts              # Migration registry and runner
│       ├── 001_initial_schema.ts
│       ├── 002_accounts_and_auth.ts
│       ├── 003_cloud_sync_metadata.ts
│       ├── 004_node_categories_and_system.ts # category column
│       └── 005_system_items_and_play_log.ts  # drop System folder, tracks.played_at
├── src/
│   ├── App.tsx                    # Main coordinator component (~5,000 lines)
│   ├── types.ts                   # Domain models (LibraryNode, Track, Category, System constants)
│   ├── api.ts                     # REST API client with automatic client-storage fallback
│   ├── index.css                  # Studio dark glass CSS, category styles, layout tokens
│   ├── services/
│   │   └── playerService.ts       # Audio queue, playback state, Deezer audio streamer
│   ├── storage/
│   │   ├── clientStorage.ts       # IndexedDB fallback engine (mirrors server/db.ts)
│   │   └── defaultSeed.ts         # Initial library seed data with categories and system node
│   └── components/
│       ├── ContextMenu.tsx        # Node & track context menu (includes Category submenus)
│       ├── CoverArt.tsx           # Procedural album art & metallic System folder icon
│       ├── FolderPickerDropdown.tsx # Move/destination dropdown with category sectioning
│       ├── FloatingMediaDrawer.tsx# Bottom audio player, waveform, Deezer streaming
│       ├── HybridSearchModal.tsx  # MusicBrainz + Discogs + Deezer unified search
│       ├── NewContainerModal.tsx  # Crate/Folder creation with category picker & chips
│       ├── NodeEditModal.tsx      # Crate/Folder editing with category picker & System lock
│       ├── MoveTracksModal.tsx    # Modal to batch move tracks across crates
│       ├── TrackEditDrawer.tsx    # Right-side inspector drawer for full track metadata
│       ├── CommandPaletteModal.tsx# ⌘K quick switcher for containers and actions
│       └── SettingsModal.tsx      # ARL tokens, Discogs keys, JSON backup/restore
```

---

## 4. Domain Model Reference

### `LibraryNode` (Crate / Folder)
Located in [`src/types.ts`](file:///Users/err/Documents/fmsort/src/types.ts):
```typescript
export interface LibraryNode {
  id: string;
  parent_id: string | null;
  type: string;             // 'Folder' | 'Label' | 'Artist' | 'Album' | 'Playlist' | 'Genre' | 'Section' | 'Era'
  name: string;
  sort_order: number;
  cover_url?: string;
  category?: string;        // Optional category grouping (e.g., 'Genres', 'Playlists', 'Collections')
  children: LibraryNode[];
  tracks: Track[];
}
```

### `Track`
```typescript
export interface Track {
  id: number;
  node_id: string;
  t: string;                // title
  a: string;                // artist
  al: string;               // album
  y: number;                // year
  f: string;                // format
  c: string;                // catalog number
  bc: string;               // barcode
  mb: string;               // MusicBrainz ID (MBID)
  isrc: string;             // ISRC code
  len: number;              // duration in seconds
  bpm: number;              // BPM
  key: string;              // musical key (e.g., '8A', 'C minor')
  sort_order: number;
  cover_url?: string;
}
```

---

## 5. Recent Work & Active Features

### 5.1. Categories Feature
- **Purpose**: Allows users to partition, section, and organize folders and crates across their library navigation.
- **Strict Scope Boundary**:
  > **IMPORTANT**: Categories must **ONLY** be visible in the Library Drawer and selector components (`FolderPickerDropdown`, `HybridSearchModal` destination picker, and Workspace Crate Picker).
  > **DO NOT** add category columns or headers to the main track table view or workspace tables.
- **Capabilities Implemented**:
  1. **Category Grouping**: Library drawer header has a toggle between hierarchical folder tree and category-sectioned views.
  2. **Collapsible Sections**: Accordion sections per category with folder count pills and expand/collapse state.
  3. **Drag & Drop**: Dragging folders directly onto category headers assigns them to that category instantly.
  4. **Context Menu**: Right-clicking single or multi-selected folders exposes a "Category" submenu with existing categories and custom category creation.
  5. **Modals**: [`NewContainerModal`](file:///Users/err/Documents/fmsort/src/components/NewContainerModal.tsx) and [`NodeEditModal`](file:///Users/err/Documents/fmsort/src/components/NodeEditModal.tsx) feature category inputs with autocomplete datalists and quick-pick chips.
  6. **Selectors**: [`FolderPickerDropdown`](file:///Users/err/Documents/fmsort/src/components/FolderPickerDropdown.tsx) and `HybridSearchModal` group eligible destination crates by category.

### 5.2. System Items Strip (replaces the old 'System' folder)
- The old pinned `system` root folder was removed (migration `005_system_items_and_play_log` deletes it, reparenting any children to root; `clientEnsureSystemItems()` does the same in IndexedDB).
- System items are declared in `SYSTEM_ITEM_IDS` in [`src/types.ts`](src/types.ts) and rendered in a fixed strip at the very top of the Library Drawer and Workspace Crate Picker — above user-pinned folders, uncategorized folders, and categories (think Discord's top-of-sidebar links). Currently: Recently Played.
- `isSystemNode(id)` is the guard for "cannot drag / pin / categorize / delete / move into".
- The server ensures system item nodes exist on boot and on `GET /api/tree` (`ensureSystemItems()` in `server/index.ts`).

### 5.3. Recently Played (append-only play log)
- `POST /api/deezer/sync-recently-played` fetches Deezer's current history window and merges it via `planRecentlyPlayedMerge()` ([`server/recentlyPlayed.ts`](server/recentlyPlayed.ts)). New plays are prepended (lower `sort_order` = newer); existing rows are never deleted or replaced; replays of the same track are separate rows.
- `tracks.played_at`: NULL = legacy row from the old delete-and-replace sync, 0 = Deezer gave no timestamp (alignment by sequence is used), >0 = unix seconds (merge by timestamp).
- Deezer only exposes a recent window of history, so FMSort's log grows from the first sync onward; enable periodic sync in Settings to avoid gaps.

---

## 6. Critical Rules & Development Conventions

### Rule 1: Dual-Storage Parity (Always Keep in Sync)
FMSort operates both with a Bun SQLite backend and completely standalone in the browser via IndexedDB.
Whenever you add or modify a column/property on nodes or tracks:
1. Update [`src/types.ts`](file:///Users/err/Documents/fmsort/src/types.ts).
2. Create/update a migration in [`server/migrations/`](file:///Users/err/Documents/fmsort/server/migrations/) and update [`server/db.ts`](file:///Users/err/Documents/fmsort/server/db.ts).
3. Update [`src/storage/clientStorage.ts`](file:///Users/err/Documents/fmsort/src/storage/clientStorage.ts) and [`src/storage/defaultSeed.ts`](file:///Users/err/Documents/fmsort/src/storage/defaultSeed.ts).

### Rule 2: Strict TypeScript Settings
The project uses strict TypeScript compiler flags (`tsconfig.json`):
- `verbatimModuleSyntax: true`: Always use `import type { ... }` for types.
- `noUncheckedIndexedAccess: true`: Array indexing (`arr[0]`) yields `T | undefined`. Always guard with optional chaining or falsy checks before accessing properties.

### Rule 3: Verification with Vite Build
- **Preferred Build Command**: `npm run build` (`vite build`).
- *Note on Sandboxed Environments*: In certain macOS sandbox or agent CLI runners, direct execution of the `bun` binary can encounter filesystem sandbox restrictions (`CouldntReadCurrentDirectory`). `npm run build` runs smoothly via Node/Vite and guarantees compilation integrity.

---

## 7. Immediate Next Steps / Pending Work

1. **More System Items**: add new ids to `SYSTEM_ITEM_IDS` and ensure their nodes in `ensureSystemItems()` (server) and `clientEnsureSystemItems()` (client).
2. **Category Customization**:
   - Optional future enhancements: color badges for categories, custom category ordering, or category filtering in the command palette.

---

## 8. Common Commands Cheat Sheet

| Task | Command |
| :--- | :--- |
| **Verify / Build Client** | `npm run build` |
| **Run Dev Backend** | `bun run dev:server` |
| **Run Dev Frontend** | `bun run dev:client` |
| **Run Migrations** | `bun run migrate` |
| **Start Production Server** | `bun start` |
