-- Which maps the app uses, switched from the control panel (lib/properties.ts). The live Google
-- map is on and the Mapbox map pictures are off, for every environment; a row already set by
-- hand is left as it is.
insert into public.system_properties (key, environment, value, active, note, updated_by)
values
  ('MAP_GOOGLE_ENABLED', 'all', 'true', true, 'Live Google map on the run and walk screen', 'migration'),
  ('MAP_MAPBOX_ENABLED', 'all', 'false', true, 'Off by default: each Mapbox picture is a paid request', 'migration')
on conflict (key, environment) do nothing;
