-- Plans: a slab now belongs to a named plan (Solo, Team…) that has a teacher limit, and a plan has
-- several student-size options. A tuition that fits no option is "custom" and is priced by hand.
ALTER TABLE billing_slab
  ADD COLUMN name text NOT NULL DEFAULT 'Standard',
  ADD COLUMN max_teachers int CHECK (max_teachers IS NULL OR max_teachers >= 1); -- null = no limit

-- Launch plans. The old slabs are closed, not deleted, so bills already sent still point at theirs.
UPDATE billing_slab SET active_to = current_date WHERE active_to IS NULL;
INSERT INTO billing_slab (name, max_teachers, min_students, max_students, monthly_price) VALUES
  ('Solo', 1, 1,   25,  19900),
  ('Solo', 1, 26,  50,  29900),
  ('Solo', 1, 51,  100, 44900),
  ('Team', 5, 1,   100, 59900),
  ('Team', 5, 101, 200, 89900),
  ('Team', 5, 201, 350, 129900);
