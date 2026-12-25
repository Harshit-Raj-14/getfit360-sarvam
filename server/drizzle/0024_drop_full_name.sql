-- Hand-written: before the whole-name column goes, an account with no username yet takes
-- its name as its username ("Harsh Arora" becomes "Harsh_Arora"), where that is a valid
-- username nobody else has.
WITH cand AS (
  SELECT id, created_at,
    left(regexp_replace(regexp_replace(btrim(full_name), '\s+', '_', 'g'), '[^A-Za-z0-9_#@-]', '', 'g'), 20) AS name
  FROM profiles WHERE username IS NULL AND full_name IS NOT NULL
), ranked AS (
  SELECT id, name, row_number() OVER (PARTITION BY lower(name) ORDER BY created_at, id) AS n
  FROM cand WHERE length(name) >= 3 AND name ~ '[A-Za-z0-9]'
)
UPDATE profiles p SET username = r.name FROM ranked r
WHERE p.id = r.id AND r.n = 1 AND NOT EXISTS (SELECT 1 FROM profiles o WHERE lower(o.username) = lower(r.name));--> statement-breakpoint
ALTER TABLE "profiles" DROP COLUMN "full_name";