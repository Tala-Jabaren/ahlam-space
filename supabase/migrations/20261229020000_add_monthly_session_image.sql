-- Adds a cover image to monthly sessions, same pattern as classes/courses/
-- products: a public URL stored on the row, uploaded through the admin's
-- signed-upload flow into the shared public product-images bucket (no new
-- bucket or storage policy needed). No RLS/column-grant change needed either -
-- unlike zoom_link, this is meant to be visible to everyone who can see the
-- session row at all.
alter table public.monthly_sessions
  add column if not exists image_url text;
