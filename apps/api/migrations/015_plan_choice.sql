-- Each option of a plan family has its own name (Solo Basic, Solo Pro, Solo Max…), and a tuition
-- chooses one. No choice yet means the bill picks the cheapest option that fits, as before.
ALTER TABLE billing_slab ADD COLUMN label text NOT NULL DEFAULT '';

UPDATE billing_slab b SET label = r.label
  FROM (SELECT id, (ARRAY['Basic', 'Pro', 'Max'])[row_number() OVER (PARTITION BY name ORDER BY min_students)] AS label
          FROM billing_slab WHERE active_to IS NULL AND name IN ('Solo', 'Team')) r
 WHERE b.id = r.id;

-- The chosen option's full name. The tuition's own admin sets it through the API, which writes
-- with the platform role, so the app role does not need a new grant.
ALTER TABLE institute_subscription ADD COLUMN plan_name text;
