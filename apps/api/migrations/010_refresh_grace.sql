-- A page change can cancel the response that carries a freshly rotated sign-in cookie, so the next page
-- presents a token that was already used and the person is signed out. A token that was just rotated
-- (not logged out, not reset) may be used once more for a few seconds. Logout and password reset
-- leave rotated_at empty, so they still end the session at once.
ALTER TABLE refresh_token ADD COLUMN rotated_at timestamptz;
