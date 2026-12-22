# Shared by setup.sh and deploy.sh. Override any of these from the environment.
# shellcheck shell=bash disable=SC2034
PROJECT="${PROJECT:?set PROJECT to your Google Cloud project id}"
REGION="${REGION:-me-central1}" # Doha
SERVICE=payment-events-receiver
SQL_INSTANCE=payments-db
CONNECTION="$PROJECT:$REGION:$SQL_INSTANCE"
RUNTIME_ACCOUNT="$SERVICE@$PROJECT.iam.gserviceaccount.com"
IMAGE="$REGION-docker.pkg.dev/$PROJECT/$SERVICE/$SERVICE"

export CLOUDSDK_CORE_PROJECT="$PROJECT" CLOUDSDK_CORE_DISABLE_PROMPTS=1
