#!/usr/bin/env bash
set -euo pipefail
# Only the disposable compose instance. Use an unpredictable, unused database name.
mkdir -p .agent
target="drill_${RANDOM}_$$"
db(){ docker compose exec -T postgres "$@"; }
db createdb -U postgres "$target"
trap 'db dropdb -U postgres "$target"' EXIT
db pg_dump -U postgres -Fc automotive_test | db pg_restore -U postgres --exit-on-error -d "$target"
for name in automotive_test "$target"; do
 db psql -XAt -U postgres -d "$name" -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'; SELECT name,digest FROM schema_history ORDER BY name; SELECT has_table_privilege('auto_app','lookup','SELECT'); SELECT count(*) FROM lookup" > ".agent/$name.restore"
done
diff -u .agent/automotive_test.restore ".agent/$target.restore"
echo 'Logical restore verified'
