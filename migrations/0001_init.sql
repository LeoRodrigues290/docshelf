-- DocShelf D1 initial schema
CREATE TABLE IF NOT EXISTS folders (
  id TEXT PRIMARY KEY,
  parent_id TEXT,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_folders_updated ON folders(updated_at);

CREATE TABLE IF NOT EXISTS docs (
  id TEXT PRIMARY KEY,
  folder_id TEXT,
  title TEXT NOT NULL,
  source_type TEXT NOT NULL,
  original_name TEXT NOT NULL,
  original_size INTEGER NOT NULL,
  content_version INTEGER NOT NULL,
  sections_json TEXT NOT NULL,
  has_original INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_docs_updated ON docs(updated_at);

CREATE TABLE IF NOT EXISTS sections (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  section_order INTEGER NOT NULL,
  markdown TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sections_doc ON sections(doc_id);
CREATE INDEX IF NOT EXISTS idx_sections_updated ON sections(updated_at);

CREATE TABLE IF NOT EXISTS annotations (
  id TEXT PRIMARY KEY,
  doc_id TEXT NOT NULL,
  section_id TEXT NOT NULL,
  anchor_json TEXT NOT NULL,
  note TEXT NOT NULL,
  color TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_annotations_doc ON annotations(doc_id);
CREATE INDEX IF NOT EXISTS idx_annotations_updated ON annotations(updated_at);

CREATE TABLE IF NOT EXISTS progress (
  doc_id TEXT PRIMARY KEY,
  section_id TEXT NOT NULL,
  offset REAL NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_progress_updated ON progress(updated_at);
