alter table niches drop constraint niches_cloud_pilot_check,
  add constraint niches_cloud_pilot_check check (cloud_pilot_start is null or slug in ('beauty', 'pickleball'));
