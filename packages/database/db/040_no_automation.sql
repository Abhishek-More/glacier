-- Offers to pause automatic posting can't be carried out any more. Ones to pause comment sending still can.
update chat_changes set state = 'replaced', decided_at = now()
  where state in ('waiting', 'failed') and action->>'type' = 'pause' and action->>'what' = 'posting';
