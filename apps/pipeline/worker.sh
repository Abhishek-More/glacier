#!/bin/sh
# Container entrypoint: studio requests start at once, the schedule is checked every 15 minutes. Failures are recorded
# on their own rows and shown in the dashboard, so nothing here stops the loop.
while :; do node index.ts listen; sleep 10; done &
while :; do
  # API-key automation (Glow Theory, Paddle IQ): one video per run.
  [ -z "${OPENAI_API_KEY:-}" ] || [ -z "${ELEVENLABS_API_KEY:-}" ] || node index.ts cloud
  # Heartbeat, studio leftovers and brands that write with the Claude and Codex logins.
  node index.ts
  sleep 900
done
