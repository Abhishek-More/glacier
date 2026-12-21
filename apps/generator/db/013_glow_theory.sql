insert into niches (slug, name, brand_name, voice, approval_required)
values ('beauty', 'Beauty', 'Glow Theory', 'af_heart', true);

insert into tips (niche_id, slug, mistake, fix, why, source_url, visuals, status)
select id, 'skin-barrier',
  'Applying more serum when skin still feels dry after moisturizing.',
  'Apply a cream with ceramides and petrolatum while skin is slightly damp.',
  'Hyaluronic acid attracts water. Ceramides help support the skin barrier and petrolatum slows water loss.',
  'https://www.aad.org/public/everyday-care/skin-care-basics/dry/dermatologists-tips-relieve-dry-skin',
  '{vanity,clock,reapply,dive,city,cells,lipids,escape,serum,attract,pair,repair,seal,damp,hold}', 'approved'
from niches where slug = 'beauty';
