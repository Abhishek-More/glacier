-- Keep the golf library and render history available without scheduling new golf shorts.
update niches set status = 'paused' where slug = 'golf';

insert into niches (slug, name, voice) values ('bouldering', 'Bouldering', 'am_fenrir');

with tip as (
  insert into tips (niche_id, slug, mistake, fix, why, source_url, visuals, status)
  select id, 'chalk-bag-spills',
    'Packing a chalk bag with the inner sleeve still open.',
    'Pull the drawcord, slide the toggle snug and check the fabric inside the rim. A chalk ball can also help contain loose powder.',
    'The stiff rim holds the bag open for dipping. The fabric sleeve and cord lock close it for transport.',
    'https://www.rei.com/learn/expert-advice/chalk-chalk-bags.html',
    '{spill,open_rim,cord_lock,gap,chalk_ball,packed}', 'approved'
  from niches where slug = 'bouldering' returning id, niche_id
), bag as (
  insert into products (niche_id, name, asin, url, category)
  select niche_id, 'Black Diamond Mojo Zip Chalk Bag', 'B00T762OV6', 'https://www.amazon.com/dp/B00T762OV6', 'Chalk bags'
  from tip returning id
)
insert into tip_products (tip_id, product_id) select tip.id, bag.id from tip cross join bag;
