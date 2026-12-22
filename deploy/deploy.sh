#!/usr/bin/env bash
# Builds the current commit, migrates the database, deploys, and checks the live service.
#   PROJECT=my-project ./deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source deploy/config.sh

if [ -n "$(git status --porcelain)" ]; then
  echo 'Commit your changes first: the deployed revision is labelled with its commit.' >&2
  exit 1
fi
commit="$(git rev-parse --short=12 HEAD)"

gcloud builds submit --tag "$IMAGE:$commit" .
digest="$(gcloud artifacts docker images describe "$IMAGE:$commit" --format 'value(image_summary.digest)')"
image="$IMAGE@$digest"

# Secrets are pinned to a version, so changing one is a deliberate edit here.
common=(
  --image "$image" --region "$REGION" --labels "commit=$commit"
  --service-account "$RUNTIME_ACCOUNT" --set-cloudsql-instances "$CONNECTION"
)

# The migration runs from the new image, before any new code. If it fails, nothing is deployed.
gcloud run jobs deploy "$SERVICE-migrate" "${common[@]}" \
  --set-secrets DATABASE_URL=database-url:1 \
  --command npm --args run,migrate --max-retries 0 --task-timeout 5m --wait

gcloud run deploy "$SERVICE" "${common[@]}" \
  --set-secrets DATABASE_URL=database-url:1,WEBHOOK_SECRET=webhook-secret:1 \
  --no-invoker-iam-check --min-instances 0 --max-instances 3 --concurrency 80 \
  --cpu 1 --memory 512Mi --timeout 30

url="$(gcloud run services describe "$SERVICE" --region "$REGION" --format 'value(status.url)')"
echo "Deployed commit $commit as $digest"
./deploy/smoke.sh "$url"
echo "$url"
