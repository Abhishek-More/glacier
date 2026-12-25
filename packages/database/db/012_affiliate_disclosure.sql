alter table niches alter column disclosure set default 'I earn commissions from qualifying purchases.';

update niches set disclosure = 'I earn commissions from qualifying purchases.'
where disclosure = 'I earn commissions from qualifying purchases. AI-generated voice.' or btrim(disclosure) = '';
