#!/usr/bin/env bash
# One-command local start for teammates: checks tools and Google login, writes .env.local
# if missing, installs dependencies and runs the dev server. Safe to run again.
# Usage: pnpm start:local   (or: bash scripts/start.sh)
set -euo pipefail
cd "$(dirname "$0")/.."

PROJECT=the-ai-edge-final-project
missing=0
need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing $1. Install: $2"
    missing=1
  fi
}
need node "https://nodejs.org (v22 or newer), or: brew install node"
need pnpm "corepack enable pnpm, or: npm install -g pnpm"
need gcloud "https://cloud.google.com/sdk/docs/install, or: brew install --cask google-cloud-sdk"
command -v ffmpeg >/dev/null 2>&1 || echo "Note: no ffmpeg on PATH, using the bundled ffmpeg-static (brew install ffmpeg is faster)."
[ "$missing" = 0 ] || exit 1

# Google login for the app (Application Default Credentials). No API keys in this project.
if ! gcloud auth application-default print-access-token >/dev/null 2>&1; then
  echo "Signing in to Google Cloud for the app (a browser window opens)..."
  gcloud auth application-default login
fi
gcloud auth application-default set-quota-project "$PROJECT" >/dev/null 2>&1 \
  || echo "Could not set the quota project. Ask the owner to add your Google account to $PROJECT."

if [ ! -f .env.local ]; then
  cp .env.example .env.local
  echo "Created .env.local from .env.example."
fi

pnpm install --frozen-lockfile

echo
echo "Starting http://localhost:3000 (Ctrl+C to stop). Real runs cost money: watch the cost meter."
exec pnpm dev
