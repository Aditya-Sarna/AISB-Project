#!/usr/bin/env bash
# Puts the study server on Google Cloud's free server. Run it in Cloud Shell (shell.cloud.google.com), in this folder:
#   bash google.sh
# Running it again updates the server; the data and the passwords stay.
set -euo pipefail
cd "$(dirname "$0")"
[ -d servers ] || cd ..   # in the project, this file is one folder deeper than in the package
[ -d servers ] && [ -f central/install.sh ] || { echo "Some files are missing. Unzip the whole package again."; exit 1; }
NAME=sovereign-study
REGION=us-central1   # free only in us-west1, us-central1 and us-east1
ZONE=$REGION-a
say() { printf '\n%s\n' "$*"; }

PROJECT=$(gcloud config get-value project 2>/dev/null || true)
if [ -z "$PROJECT" ] || [ "$PROJECT" = "(unset)" ]; then say "Choose a project first: gcloud config set project YOUR_PROJECT_ID"; exit 1; fi
say "Project: $PROJECT"
read -r -p "The server's address, such as my-study.duckdns.org: " HOST
HOST=$(printf '%s' "$HOST" | tr 'A-Z' 'a-z' | sed -e 's#^https\{0,1\}://##' -e 's#/.*$##')
if ! printf '%s' "$HOST" | grep -Eq '^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$'; then say "That isn't an address like my-study.duckdns.org."; exit 1; fi

say "Preparing Google Cloud (a minute or two the first time)"
gcloud services enable compute.googleapis.com --quiet
gcloud compute addresses describe $NAME --region=$REGION >/dev/null 2>&1 || gcloud compute addresses create $NAME --region=$REGION --quiet
IP=$(gcloud compute addresses describe $NAME --region=$REGION --format='value(address)')
gcloud compute firewall-rules describe $NAME-web >/dev/null 2>&1 || gcloud compute firewall-rules create $NAME-web --allow=tcp:80,tcp:443 --target-tags=$NAME --quiet
# e2-micro, a standard disk of 30 GB and no snapshots: other choices cost money. The server gets no rights in the project.
gcloud compute instances describe $NAME --zone=$ZONE >/dev/null 2>&1 || gcloud compute instances create $NAME --zone=$ZONE --machine-type=e2-micro \
  --image-family=debian-13 --image-project=debian-cloud --boot-disk-size=30GB --boot-disk-type=pd-standard \
  --address="$IP" --tags=$NAME --no-service-account --no-scopes --shielded-secure-boot --deletion-protection --quiet

say "The server's number is: $IP"
echo "In DuckDNS, put this number in the \"current ip\" box of $HOST and press \"update ip\"."
until getent ahostsv4 "$HOST" 2>/dev/null | grep -q "^$IP "; do
  read -r -p "Press Enter when that's done (or type q to stop; run this again later): " A
  if [ "$A" = q ]; then exit 1; fi
  getent ahostsv4 "$HOST" 2>/dev/null | grep -q "^$IP " || echo "$HOST doesn't lead to $IP yet. It can take a few minutes."
done

say "Connecting"
for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do gcloud compute ssh $NAME --zone=$ZONE --quiet --command=true >/dev/null 2>&1 && UP=1 && break; sleep 10; done
if [ -z "${UP:-}" ]; then say "The server doesn't answer. Wait a minute, then run this again."; exit 1; fi
gcloud compute ssh $NAME --zone=$ZONE --quiet --command='rm -rf "$HOME/study-new" && mkdir "$HOME/study-new"'
gcloud compute scp --recurse --zone=$ZONE --quiet central servers $NAME:study-new/
gcloud compute ssh $NAME --zone=$ZONE --quiet -- -t "sudo bash study-new/central/install.sh $HOST; r=\$?; rm -rf study-new; exit \$r"
