#!/bin/sh
# Runs the tests against a throwaway bored_test database and a server on port 4802 with alerts only logged.
set -e
cd "$(dirname "$0")/.."
export BORED_DATABASE_URL=postgres://localhost/bored_test BORED_PORT=4802 BORED_ALERTS=log BORED_OWNER=owner BORED_NOTIFIER=off BORED_UPLOADS="$PWD/logs/test-uploads" BORED_TEST_URL=http://127.0.0.1:4802
dropdb --if-exists bored_test
createdb bored_test
mkdir -p logs
node scripts/migrate.mjs > /dev/null
node src/server.mjs > logs/test-server.log 2>&1 &
server=$!
trap 'kill $server' EXIT
until curl -s -o /dev/null $BORED_TEST_URL/api/limits; do sleep 0.2; done
node --test tests/*.test.mjs
