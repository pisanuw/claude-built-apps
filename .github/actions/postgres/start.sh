#!/usr/bin/env bash
# Installs PostgreSQL 17 from the PostgreSQL project's own apt repository and starts it on 127.0.0.1:$PORT.
# The runner's own PostgreSQL is another major version (18 on ubuntu-26.04), so it is not used.
set -euo pipefail

MAJOR=17
: "${PORT:?the action passes the port}"
BIN=/usr/lib/postgresql/$MAJOR/bin
LIST=/etc/apt/sources.list.d/ci-pgdg.list
# The repository's signing key comes with the runner's postgresql-common package, so none is downloaded.
KEY=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc
APT=(sudo env DEBIAN_FRONTEND=noninteractive UCF_FORCE_CONFFOLD=1 apt-get -q
  -o Acquire::Retries=3 -o Acquire::https::Timeout=30 -o DPkg::Lock::Timeout=120 -o Dpkg::Options::=--force-confold)

install_postgres() {
  local codename attempt
  codename=$(. /etc/os-release && echo "$VERSION_CODENAME")
  # Gone again when this script ends, however it ends: a later apt-get update in the job (playwright install
  # --with-deps) must not depend on this host. The key stays; it is the runner's own.
  trap 'sudo rm -f "$LIST"' EXIT
  echo "deb [signed-by=$KEY] https://apt.postgresql.org/pub/repos/apt $codename-pgdg main" | sudo tee "$LIST"
  # The package would otherwise create and start a cluster of its own.
  echo 'create_main_cluster = false' | sudo tee -a /etc/postgresql-common/createcluster.conf >/dev/null

  for attempt in 1 2 3 4; do
    # The runner already has what the package depends on, so the first try reads only this repository's list.
    local only=()
    if [ "$attempt" = 1 ]; then
      only=(-o "Dir::Etc::sourcelist=$LIST" -o Dir::Etc::sourceparts=- -o APT::Get::List-Cleanup=0)
    fi
    if "${APT[@]}" "${only[@]}" update && "${APT[@]}" install -y --no-install-recommends "postgresql-$MAJOR"; then
      echo "Installed postgresql-$MAJOR $(dpkg-query -W -f='${Version}' "postgresql-$MAJOR") from apt.postgresql.org (try $attempt)."
      return 0
    fi
    echo "::warning title=Postgres $MAJOR for tests::apt.postgresql.org: try $attempt of 4 failed (see this step's log)."
    [ "$attempt" = 4 ] || sleep $((attempt * 10))
  done
  echo "::error title=Postgres $MAJOR for tests::Could not install postgresql-$MAJOR from apt.postgresql.org in 4 tries. The database tests did not run."
  return 1
}

[ -x "$BIN/postgres" ] || install_postgres

DIR=$(mktemp -d "${RUNNER_TEMP:-/tmp}/postgres-$PORT.XXXXXX")
# As the official Docker image sets it up (superuser postgres, UTF8, a password over TCP), except the locale: the
# image's en_US.utf8 may not exist on a runner, C.UTF-8 always does. --no-sync: the data is thrown away.
"$BIN/initdb" -D "$DIR/data" --username=postgres --pwfile=<(echo race) --auth=scram-sha-256 \
  --encoding=UTF8 --locale=C.UTF-8 --no-sync >"$DIR/initdb.log" || { cat "$DIR/initdb.log"; exit 1; }
if ! "$BIN/pg_ctl" -D "$DIR/data" -l "$DIR/server.log" -w -t 60 \
  -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" start; then
  cat "$DIR/server.log"
  echo "::error title=Postgres $MAJOR for tests::The server did not start on port $PORT (its log is above)."
  exit 1
fi

# The way the tests connect: over TCP, with the password.
version=$(PGPASSWORD=race "$BIN/psql" -h 127.0.0.1 -p "$PORT" -U postgres -d postgres -Atqc 'show server_version')
[ "${version%%.*}" = "$MAJOR" ] || { echo "::error::Expected PostgreSQL $MAJOR on port $PORT, found $version."; exit 1; }
echo "PostgreSQL $version is listening on 127.0.0.1:$PORT."
