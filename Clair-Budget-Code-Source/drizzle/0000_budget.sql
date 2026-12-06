CREATE TABLE budget_entries (
  owner TEXT NOT NULL,
  collection TEXT NOT NULL,
  id TEXT NOT NULL,
  value TEXT,
  PRIMARY KEY (owner,collection,id)
);
--> statement-breakpoint
CREATE TABLE applied_changes (
  owner TEXT NOT NULL,
  id TEXT NOT NULL,
  PRIMARY KEY (owner,id)
);
