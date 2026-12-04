CREATE TABLE challenge_players (
  user_id TEXT PRIMARY KEY,
  handle TEXT NOT NULL COLLATE NOCASE UNIQUE
);
--> statement-breakpoint
CREATE TABLE challenges (
  id TEXT PRIMARY KEY,
  creator TEXT NOT NULL REFERENCES challenge_players(user_id),
  target TEXT REFERENCES challenge_players(user_id),
  opponent TEXT REFERENCES challenge_players(user_id),
  metric TEXT NOT NULL CHECK (metric IN ('xp', 'points', 'wins')),
  days INTEGER NOT NULL CHECK (days BETWEEN 1 AND 30),
  created INTEGER NOT NULL,
  starts INTEGER,
  ends INTEGER,
  seed TEXT NOT NULL
);
--> statement-breakpoint
CREATE INDEX challenges_creator ON challenges(creator, created);
--> statement-breakpoint
CREATE INDEX challenges_target ON challenges(target, created);
--> statement-breakpoint
CREATE INDEX challenges_opponent ON challenges(opponent, created);
--> statement-breakpoint
CREATE TABLE challenge_forecasts (
  challenge_id TEXT NOT NULL REFERENCES challenges(id),
  player TEXT NOT NULL REFERENCES challenge_players(user_id),
  round INTEGER NOT NULL CHECK (round BETWEEN 0 AND 89),
  probability INTEGER NOT NULL CHECK (probability BETWEEN 0 AND 100),
  PRIMARY KEY (challenge_id, player, round)
);
