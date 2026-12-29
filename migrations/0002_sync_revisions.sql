-- Orders sync by a server-side revision instead of device clocks.
CREATE TABLE sync_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  rev INTEGER NOT NULL
);

ALTER TABLE folders ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE docs ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sections ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE annotations ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE progress ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;

UPDATE folders SET rev = rowid;
UPDATE docs SET rev = rowid;
UPDATE sections SET rev = rowid;
UPDATE annotations SET rev = rowid;
UPDATE progress SET rev = rowid;

INSERT INTO sync_state (id, rev)
SELECT 1, MAX(
  COALESCE((SELECT MAX(rev) FROM folders), 0),
  COALESCE((SELECT MAX(rev) FROM docs), 0),
  COALESCE((SELECT MAX(rev) FROM sections), 0),
  COALESCE((SELECT MAX(rev) FROM annotations), 0),
  COALESCE((SELECT MAX(rev) FROM progress), 0)
);

DROP INDEX idx_folders_updated;
DROP INDEX idx_docs_updated;
DROP INDEX idx_sections_updated;
DROP INDEX idx_annotations_updated;
DROP INDEX idx_progress_updated;

CREATE INDEX idx_folders_rev ON folders(rev);
CREATE INDEX idx_docs_rev ON docs(rev);
CREATE INDEX idx_sections_rev ON sections(rev);
CREATE INDEX idx_annotations_rev ON annotations(rev);
CREATE INDEX idx_progress_rev ON progress(rev);
