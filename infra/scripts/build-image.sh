#!/usr/bin/env bash
# Build the agent image from the COMMITTED HEAD only (uncommitted changes are
# left out) with Cloud Build, tagged with the short commit sha.
# Run from anywhere:  infra/scripts/build-image.sh
# Then set image_tag = "<printed tag>" and deploy_service = true in terraform.tfvars.
set -euo pipefail

PROJECT=the-ai-edge-final-project
REGION=us-central1
REPO_ROOT=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
TAG=$(git -C "$REPO_ROOT" rev-parse --short HEAD)
IMAGE="$REGION-docker.pkg.dev/$PROJECT/chapter2reel/agent:$TAG"
# Terraform's function-builder SA has roles/cloudbuild.builds.builder (push to
# Artifact Registry, read the uploaded source, write logs).
BUILD_SA="projects/$PROJECT/serviceAccounts/function-builder@$PROJECT.iam.gserviceaccount.com"

if [ -n "$(git -C "$REPO_ROOT" status --porcelain)" ]; then
  echo "Note: uncommitted changes are NOT in this image (building $TAG)." >&2
fi

SRC=$(mktemp -d)
trap 'rm -rf "$SRC"' EXIT
git -C "$REPO_ROOT" archive HEAD | tar -x -C "$SRC"

gcloud builds submit "$SRC" \
  --project "$PROJECT" --region "$REGION" \
  --tag "$IMAGE" \
  --service-account "$BUILD_SA" \
  --default-buckets-behavior regional-user-owned-bucket

echo "Built $IMAGE"
echo "image_tag = \"$TAG\""
