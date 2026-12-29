# DocShelf

Local-first document organizer, reader, and Markdown editor with inline annotations. Designed for desktop and mobile browsers, with optional synchronization on Cloudflare Pages, D1, and R2.

## Features

- **Library organization**: nested folders (create, rename, move, delete), breadcrumbs, grid/list views, and instant search.
- **Multi-format import**: imports `.md`, `.pdf`, `.docx`, and `.epub` files via file picker, drag-and-drop, or directory import, converting documents client-side into editable Markdown sections while preserving original files.
- **Responsive reader**: Sepia, Dark, and Light themes; adjustable font size and line height; self-hosted typography; table of contents; reading progress persistence; and read-only Original PDF view.
- **Resilient annotations**: highlight and annotate passages with pastel colors on desktop (hover preview and floating composer) and touch devices (bottom action bar and detail sheet), global annotation search (`/`), and JSON export/import.
- **Markdown editor**: CodeMirror 6 editor with live preview (split pane on desktop, tabs on mobile) and automatic annotation re-anchoring on save.
- **Offline & sync**: works offline via IndexedDB and PWA caching with zero external runtime requests; optional same-origin sync via Cloudflare Pages Functions, D1, R2, and Cloudflare Access.

## Getting Started

```bash
npm install
npm run dev
```

## Scripts

| Command             | Description                                         |
| ------------------- | --------------------------------------------------- |
| `npm run dev`       | Start local development server                      |
| `npm run build`     | Type-check and build production bundle              |
| `npm run preview`   | Preview production build locally                    |
| `npm run typecheck` | Run TypeScript checks (app, tooling, and functions) |
| `npm run lint`      | Run ESLint                                          |
| `npm test`          | Run Vitest suite                                    |

## Cloudflare Deployment (Optional)

1. Connect this repository to **Cloudflare Pages** with build command `npm run build` and output directory `dist`.
2. Create a D1 database and apply `migrations/0001_init.sql`, create an R2 bucket, and bind them as `DB` and `BUCKET` (see `wrangler.toml`).
3. Protect the Pages domain with **Cloudflare Access** and configure `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` environment variables.
