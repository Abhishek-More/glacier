-- What only one platform takes, such as Instagram collaborators or YouTube tags. {} is the platform's own defaults.
alter table posts
  add column options jsonb not null default '{}',
  -- Posted under the video once it is out, instead of the brand's own first comment.
  add column first_comment text not null default '' check (length(first_comment) <= 500);

-- YouTube is told about AI from now on. Nobody was asked about it for posts already waiting, so they go out as they would have.
update posts p set made_with_ai = false from accounts a where a.id = p.account_id and a.platform = 'youtube' and p.state <> 'published';
