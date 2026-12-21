#!/bin/sh
# Nightly encrypted backup on the server, run from the repository directory by the server's `amigastos-backup` job.
# Takes an online SQLite snapshot, encrypts it to the public key in backups/recipient.txt, keeps no plain copy and deletes
# encrypted copies older than 30 days. The private key never lives on the server.
set -eu

cd "$(dirname "$0")/.."

recipient="backups/recipient.txt"
snapshot="amigastos-$(date -u +%Y%m%dT%H%M%SZ).sqlite"

if [ ! -s "$recipient" ]; then
	echo "No backup recipient in $recipient" >&2
	exit 1
fi

install -d -m 700 backups
umask 077

# Set before the snapshot starts, so one that fails halfway leaves no plain copy in the volume either.
trap 'docker compose exec -T web rm -f "/data/$snapshot"; rm -f "backups/$snapshot"' EXIT
docker compose exec -T web node out/server/snapshot.js "/data/$snapshot"
docker compose cp "web:/data/$snapshot" "backups/$snapshot"
age -R "$recipient" -o "backups/$snapshot.age" "backups/$snapshot"

# -mtime +29 matches copies 30 full days old or more.
find backups -name 'amigastos-*.sqlite.age' -mtime +29 -delete
