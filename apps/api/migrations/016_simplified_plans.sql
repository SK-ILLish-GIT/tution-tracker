-- Simplified launch plans. Solo is for one teacher; Team is for up to three. Each plan has a Basic
-- option (1–50 students) and a Pro option (51 students and up, no upper limit). A tuition with more
-- than three teachers is custom and is priced by hand. Prices are in paise.
-- The previous slabs are closed, not deleted, so bills already sent still point at theirs.
UPDATE billing_slab SET active_to = current_date WHERE active_to IS NULL;
INSERT INTO billing_slab (name, label, max_teachers, min_students, max_students, monthly_price) VALUES
  ('Solo', 'Basic', 1, 1,  50,   54900),  -- ₹549
  ('Solo', 'Pro',   1, 51, NULL, 74900),  -- ₹749
  ('Team', 'Basic', 3, 1,  50,   79900),  -- ₹799
  ('Team', 'Pro',   3, 51, NULL, 119900); -- ₹1,199
