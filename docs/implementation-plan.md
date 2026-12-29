# DocShelf — Implementation Plan

Document reader, editor, and organizer with inline annotations. Built local-first for desktop and mobile browsers, with optional synchronization backed by Cloudflare Pages Functions, D1, and R2.

## Architecture Overview

### Unified Document Pipeline

Imported files (`.md`, `.pdf`, `.docx`, `.epub`) are parsed and normalized into structured Markdown sections in the browser. PDF parsing runs in a Web Worker.

- **Single responsive reader** with user-controlled typography, line height, and color themes across desktop and mobile viewports.
- **Unified annotation model** using resilient W3C-style text anchors (offsets + exact quote + surrounding context) rather than brittle coordinate overlays.
- **Editable documents** regardless of source format, while preserving the original binary asset for download and read-only original PDF viewing.

| Format  | Conversion Pipeline                                | Notes                                                                                                                                                                             |
| ------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.md`   | Direct parse + section splitting by headings       | Lossless                                                                                                                                                                          |
| `.docx` | `mammoth` (HTML) → `DOMPurify` → `turndown` (GFM)  | Preserves headings, lists, tables, and embedded images                                                                                                                            |
| `.epub` | `jszip` → OPF/spine/TOC → `DOMPurify` → `turndown` | Chapter-level sections and embedded assets                                                                                                                                        |
| `.pdf`  | `pdfjs-dist` text extraction + layout heuristics   | Detects headings by font size, rejoins hyphenated lines, strips repeated headers/footers. Scanned image-only PDFs fall back to read-only Original view (OCR out of scope for v1). |

### Data Model

- `folders`: hierarchical virtual folders (`id`, `parentId`, `name`, timestamps, `deletedAt`).
- `docs`: document metadata (`id`, `folderId`, `title`, `sourceType`, `originalName`, `originalSize`, `contentVersion`, `sections`, timestamps, `deletedAt`).
- `sections`: ordered Markdown chunks (`id`, `docId`, `order`, `markdown`).
- `annotations`: text anchor (`start`, `end`, `quote`, `prefix`, `suffix`), `note`, pastel `color`, `status` (`anchored` | `orphaned`), timestamps, `deletedAt`.
- `progress`: last read section and scroll offset per document.
- `blobs`: original binary files and extracted images.
- `outbox`: pending sync mutations.
- `meta`: sync cursor.

### Storage & Sync

- **Local-first**: IndexedDB (`docshelf`) with versioned migrations via `idb`. Works completely offline with zero external runtime network requests.
- **Optional Sync Backend**: Cloudflare Pages Functions (`/api/sync`, `/api/blobs/*`) backed by D1 (folders, documents, sections, annotations, progress) and R2 (original files, images). The server stamps every write with an increasing revision, and clients pull whatever is newer than the last revision they saw, so ordering never depends on device clocks. Conflicts resolve by last write (`updatedAt`); deletions are final and also remove the stored files.
- **Access Control**: Protected via Cloudflare Access JWT validation (`Cf-Access-Jwt-Assertion`), bypassed only in local development.

### Desktop & Mobile UX

| Interaction         | Desktop (`hover: hover`)                                   | Mobile / Touch (`pointer: coarse`)                                                 |
| ------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Selection detection | Debounced `selectionchange`                                | Debounced `selectionchange`                                                        |
| Create annotation   | Floating pencil action anchored near selection end         | Fixed bottom action bar (colors + Note), avoiding native OS selection menu overlap |
| View annotation     | Hover preview; click to pin with Edit/Delete               | Tap highlight to open bottom sheet                                                 |
| Editor              | Split pane (editor + live preview)                         | Tabbed Edit / Preview                                                              |
| File import         | File picker, drag-and-drop, directory picker with fallback | Multi-file picker                                                                  |

### Visual Comfort

- Themes: Sepia default (`#F5F0E6` / `#2B2B2B`), Dark (`#1E1E1E` / `#D8D8D8`), Light (`#FFFFFF` / `#222222`).
- Self-hosted fonts (`@fontsource`): `Atkinson Hyperlegible` (UI) and `Source Serif 4` (reading surface).
- Pastel highlights (opacity `0.45`): `#F7E59A`, `#B8E0B8`, `#B8D8F0`, `#F0C0D0`.
- Touch targets >= 44px, safe-area insets, `prefers-reduced-motion` support, 150ms transitions.

## Scope Boundaries (v1)

1. Annotations apply to the normalized Reader view; Original PDF view is read-only.
2. Editing modifies internal Markdown sections and exports as `.md`; original source files remain untouched for download.
3. OCR for scanned image-only PDFs is out of scope for v1.

## Implementation Phases

| Phase                  | Deliverable                                                                                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Foundation          | Project scaffold, TypeScript, ESLint/Prettier, CI workflow, themes, self-hosted fonts, responsive shell, routing                                        |
| 1. Data Layer          | Domain types, IndexedDB schema & migrations, repository layer, unit tests                                                                               |
| 2. Library             | Drive-style home (grid/list), folder CRUD, move dialog, breadcrumbs, search, context menus                                                              |
| 3. Import & Conversion | MD/DOCX/EPUB/PDF converters, image extraction, import queue, drag-and-drop, directory picker                                                            |
| 4. Reader              | Section-based reader, typography/theme toolbar, TOC, reading progress, read-only Original PDF viewer                                                    |
| 5. Annotations         | Desktop/mobile selection controller, resilient text anchoring, highlight rendering, tooltip/bottom sheet, side panel, global search, JSON export/import |
| 6. Editor              | CodeMirror 6 Markdown editor, live preview, section save with annotation re-anchoring & orphan handling, Markdown download                              |
| 7. Sync Backend        | Cloudflare Pages Functions, D1 SQL migrations, R2 blob endpoints, Access JWT verification, outbox sync client, local `wrangler` verification            |
| 8. PWA & Polish        | Web manifest & offline caching, storage persistence, Playwright desktop + mobile e2e tests, concise README                                              |
| 9. Deployment          | Connect repository to Cloudflare Pages, provision D1/R2, configure Cloudflare Access                                                                    |
