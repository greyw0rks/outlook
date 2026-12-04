ALTER TABLE challenges ADD COLUMN feed_version INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE challenge_market_results (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  round INTEGER NOT NULL CHECK (round BETWEEN 0 AND 89),
  outcome INTEGER NOT NULL CHECK (outcome IN (0,1)),
  opening REAL NOT NULL,
  closing REAL NOT NULL,
  PRIMARY KEY (challenge_id,round)
);
