#!/usr/bin/env bash
# Creates what the service needs, once. Safe to run again: it skips what exists.
# CREATES BILLABLE RESOURCES: the smallest Cloud SQL instance runs, and costs, all the time.
#   PROJECT=my-project ./deploy/setup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source deploy/config.sh

exists() { "$@" >/dev/null 2>&1; }

gcloud services enable run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com \
  artifactregistry.googleapis.com cloudbuild.googleapis.com

exists gcloud artifacts repositories describe "$SERVICE" --location "$REGION" ||
  gcloud artifacts repositories create "$SERVICE" --location "$REGION" --repository-format docker

# Cloud Build runs as the Compute Engine default account in new projects.
number="$(gcloud projects describe "$PROJECT" --format 'value(projectNumber)')"
gcloud projects add-iam-policy-binding "$PROJECT" --condition None --quiet >/dev/null \
  --member "serviceAccount:$number-compute@developer.gserviceaccount.com" \
  --role roles/cloudbuild.builds.builder

# The service runs as its own account, which can reach the database and read two secrets.
exists gcloud iam service-accounts describe "$RUNTIME_ACCOUNT" ||
  gcloud iam service-accounts create "$SERVICE"
gcloud projects add-iam-policy-binding "$PROJECT" --condition None --quiet >/dev/null \
  --member "serviceAccount:$RUNTIME_ACCOUNT" --role roles/cloudsql.client

# The public address has no authorized networks, so only Google's authenticated proxy gets in.
exists gcloud sql instances describe "$SQL_INSTANCE" ||
  gcloud sql instances create "$SQL_INSTANCE" --region "$REGION" \
    --database-version POSTGRES_18 --edition enterprise --tier db-f1-micro \
    --storage-size 10 --no-storage-auto-increase --ssl-mode ENCRYPTED_ONLY \
    --backup --backup-start-time 00:00
exists gcloud sql databases describe payments --instance "$SQL_INSTANCE" ||
  gcloud sql databases create payments --instance "$SQL_INSTANCE"

secret() { # name; the value comes from stdin
  gcloud secrets create "$1" --replication-policy automatic --data-file -
}
if ! exists gcloud secrets describe database-url; then
  password="$(openssl rand -hex 24)"
  gcloud sql users create app --instance "$SQL_INSTANCE" --password "$password"
  printf 'postgresql://app:%s@/payments?host=/cloudsql/%s' "$password" "$CONNECTION" | secret database-url
fi
# The assessment's test secret, published in its brief.
exists gcloud secrets describe webhook-secret ||
  printf %s "${WEBHOOK_SECRET:-whsec_wathba_task}" | secret webhook-secret
for name in database-url webhook-secret; do
  gcloud secrets add-iam-policy-binding "$name" --quiet >/dev/null \
    --member "serviceAccount:$RUNTIME_ACCOUNT" --role roles/secretmanager.secretAccessor
done

echo "Ready. Next: PROJECT=$PROJECT ./deploy/deploy.sh"
