-- Who a workspace is to Stripe. The customer stays once they opened checkout; the subscription is only here while it pays for
-- their plan. Both are written by the server alone: glacier_app may read them and nothing else.
alter table workspaces add column stripe_customer text unique, add column stripe_subscription text unique;
