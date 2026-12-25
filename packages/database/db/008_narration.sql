-- Claude's narration, saved before Astra directs it, so an Astra failure retries without rewriting.
-- videos.script stays the complete Script that voice, render and QA consume.
alter table videos add column narration jsonb;
