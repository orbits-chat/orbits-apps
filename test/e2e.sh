#!/usr/bin/env bash
# End-to-end test: a fresh space server (from the space-new-backend checkout next to this one, or SPACE_BACKEND), these
# apps and a fake model, all in the space container's network so everything is "localhost" (http redirects need it).
set -euo pipefail
cd "$(dirname "$0")/.."
backend=${SPACE_BACKEND:-../space-new-backend}
project=spaceappse2e
trap 'docker rm -f $project-apps $project-llm >/dev/null 2>&1; (cd "$backend" && docker compose -p $project down -v >/dev/null 2>&1); rm -f "${override:-}"' EXIT
override=$(mktemp --suffix=.yml)
printf 'services:\n  space:\n    environment:\n      SPACE_WEBHOOK_ALLOW_PRIVATE: "true"\n' > "$override" # manifests on http://localhost
compose() { (cd "$backend" && docker compose -p $project -f docker-compose.yml -f "$override" "$@"); }
(cd "$backend" && ./scripts/setup.sh >/dev/null)
compose up -d --build >/dev/null
space=$(compose ps -q space)
for i in $(seq 1 90); do docker exec "$space" sh -c 'exec 3<>/dev/tcp/127.0.0.1/8080' 2>/dev/null && break; sleep 2; done
net="--network container:$space"
docker run -d --name $project-llm $net -v "$PWD/test:/t:ro" node:22-alpine node /t/fake-llm.mjs >/dev/null
docker run -d --name $project-apps $net -v "$PWD:/app:ro" -w /app -e DATA_DIR=/tmp/data -e PUBLIC_URL=http://localhost:3000 \
  -e ALLOW_PRIVATE_SERVERS=true -e TICK_MS=1000 node:22-alpine node --no-warnings src/main.mjs >/dev/null
sleep 2
docker run --rm $net -v "$PWD/test:/t:ro" node:22-alpine node /t/e2e.mjs || { docker logs $project-apps 2>&1 | tail -30; exit 1; }
