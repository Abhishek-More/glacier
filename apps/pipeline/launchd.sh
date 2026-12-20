#!/bin/sh
# Installs or removes the per-user launchd timer that runs `pnpm pipeline` every 15 minutes.
# Usage (from the repo root): pnpm pipeline:timer install | pnpm pipeline:timer remove
# The plist holds only paths. Secrets stay in .env files read by the pipeline at run time;
# codex and claude use their own logins, so install as the user who ran `codex login` and `claude auth login`.
set -eu

label=com.glacier.pipeline
plist="$HOME/Library/LaunchAgents/$label.plist"
service="gui/$(id -u)/$label"

[ "$(uname -s)" = Darwin ] || { echo "The pipeline timer needs macOS launchd" >&2; exit 1; }

case "${1:-}" in
  install) ;;
  remove)
    launchctl bootout "$service" 2>/dev/null || true
    rm -f "$plist"
    echo "Removed $label"
    exit 0
    ;;
  *) echo "Usage: pnpm pipeline:timer install|remove" >&2; exit 2 ;;
esac

root=$(cd "$(dirname "$0")/../.." && pwd -P)
logs="$HOME/Library/Logs/glacier"

# launchd starts jobs with a bare PATH, so pin the directories of the tools the run needs.
path=
for tool in node pnpm uv ffmpeg ffprobe codex claude; do
  bin=$(command -v "$tool") || { echo "$tool is not on PATH; install it first" >&2; exit 1; }
  dir=$(dirname "$bin")
  case ":$path:" in *":$dir:"*) ;; *) path="${path:+$path:}$dir" ;; esac
done
path="$path:/usr/bin:/bin:/usr/sbin:/sbin"
pnpm=$(command -v pnpm)
codex login status >/dev/null 2>&1 || { echo "codex is not logged in; run \`codex login\` as this user first" >&2; exit 1; }
# Same Claude login check the pipeline runs, with the launchd PATH and no inherited secrets.
(cd "$root" && env -i HOME="$HOME" PATH="$path" TMPDIR="${TMPDIR:-/tmp}" node --input-type=module -e "
  import { requireClaudeLogin } from './packages/claude/index.ts';
  await requireClaudeLogin().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exit(1); });
")

xml() { printf '%s' "$1" | sed 's/&/\&amp;/g; s/</\&lt;/g; s/>/\&gt;/g'; }

mkdir -p "$logs" "$(dirname "$plist")"
cat > "$plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$label</string>
  <key>ProgramArguments</key>
  <array>
    <string>$(xml "$pnpm")</string>
    <string>pipeline</string>
  </array>
  <key>WorkingDirectory</key><string>$(xml "$root")</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>$(xml "$path")</string>
  </dict>
  <key>StartInterval</key><integer>900</integer>
  <key>StandardOutPath</key><string>$(xml "$logs/pipeline.log")</string>
  <key>StandardErrorPath</key><string>$(xml "$logs/pipeline.log")</string>
</dict>
</plist>
EOF
chmod 644 "$plist"
plutil -lint "$plist" >/dev/null

# Reinstalling replaces the previous definition.
launchctl bootout "$service" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$plist"
echo "Installed $label: runs \`pnpm pipeline\` in $root every 15 minutes. Logs: $logs/pipeline.log"
