begin;

create table public.site_images (
  id uuid primary key default gen_random_uuid(),
  placement text not null check (placement in ('about_portrait', 'about_studio', 'about_story', 'about_gallery', 'home_gallery')),
  photo_url text not null check (length(btrim(photo_url)) > 0),
  caption text,
  display_order integer not null default 0
);

create unique index site_images_unique_about_slot
  on public.site_images (placement)
  where placement in ('about_portrait', 'about_studio', 'about_story');
create index site_images_gallery_order
  on public.site_images (placement, display_order, id);

insert into public.site_images (placement, photo_url) values
  ('about_portrait', '/images/mainaboutpic.png'),
  ('about_studio', '/images/secondabourpage.png'),
  ('about_story', '/images/story-waterfall.png');

-- Copy the homepage's current pictures once so each gallery can be edited independently.
insert into public.site_images (id, placement, photo_url, caption, display_order)
select id, 'home_gallery', photo_url, caption, display_order
from (
  select *
  from public.trip_gallery_photos
  where is_published
  order by display_order, id
  limit 16
) as current_home_photos;

alter table public.site_images enable row level security;
revoke all on public.site_images from public, anon, authenticated;
grant select on public.site_images to anon, authenticated;
grant insert, update, delete on public.site_images to authenticated;

create policy "Visitors can read site images"
  on public.site_images for select to anon, authenticated using (true);
create policy "Admins can add site images"
  on public.site_images for insert to authenticated with check ((select public.is_admin()));
create policy "Admins can change site images"
  on public.site_images for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "Admins can remove site gallery images"
  on public.site_images for delete to authenticated
  using (placement in ('about_gallery', 'home_gallery') and (select public.is_admin()));

notify pgrst, 'reload schema';
commit;
