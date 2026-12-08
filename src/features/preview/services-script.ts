import { shellQuote } from "./run-script";

/**
 * Bash that starts the services a preview may need, inside its sandbox.
 * They listen on the loopback address only and hold nothing but test data,
 * so they accept any password: the application is their only client.
 * Each block runs under `set -e` (see run-script.ts): a failing line stops it.
 */
export function serviceScripts(input: {
  /** A folder of the sandbox the application's account cannot write to. */
  dataDir: string;
  postgresPort: number;
  redisPort: number;
  /** The unprivileged account of the sandbox, when it has one. */
  appUser: string | null;
}): { startPostgres: string; startRedis: string; databaseUrl: string; redisUrl: string } {
  const pgData = `${input.dataDir}/postgres`;
  const redisData = `${input.dataDir}/redis`;
  const asApp = input.appUser ? `runuser -u ${input.appUser} -- ` : "";
  const startPostgres = [
    'PG_BIN=$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -n 1)',
    'if [ -z "$PG_BIN" ]; then echo "PostgreSQL is not installed in this sandbox."; exit 1; fi',
    `PG_DATA=${shellQuote(pgData)}`,
    'mkdir -p "$PG_DATA"',
    // PostgreSQL refuses to run as root: it gets its own account when we are root.
    'if [ "$(id -u)" = "0" ]; then chown postgres "$PG_DATA"; pg() { runuser -u postgres -- "$@"; }; else pg() { "$@"; }; fi',
    'pg "$PG_BIN/initdb" -D "$PG_DATA" -U app -A trust -E UTF8 > /dev/null',
    `pg "$PG_BIN/pg_ctl" -D "$PG_DATA" -l "$PG_DATA/server.log" -o "-p ${input.postgresPort} -c listen_addresses=127.0.0.1 -c unix_socket_directories=''" -w -t 60 start > /dev/null`,
    `pg "$PG_BIN/createdb" -h 127.0.0.1 -p ${input.postgresPort} -U app app`,
    'echo "PostgreSQL is ready."',
  ].join("\n");
  const startRedis = [
    'if ! command -v redis-server > /dev/null; then echo "Redis is not installed in this sandbox."; exit 1; fi',
    `mkdir -p ${shellQuote(redisData)}`,
    ...(input.appUser ? [`chown ${input.appUser} ${shellQuote(redisData)}`] : []),
    `${asApp}redis-server --port ${input.redisPort} --bind 127.0.0.1 --daemonize yes --dir ${shellQuote(redisData)} --save '' --appendonly no --logfile ${shellQuote(`${redisData}/server.log`)} > /dev/null`,
    `for attempt in $(seq 1 40); do if redis-cli -p ${input.redisPort} ping 2>/dev/null | grep -q PONG; then break; fi; sleep 0.5; done`,
    `redis-cli -p ${input.redisPort} ping | grep -q PONG`,
    'echo "Redis is ready."',
  ].join("\n");
  return {
    startPostgres,
    startRedis,
    databaseUrl: `postgresql://app:app@127.0.0.1:${input.postgresPort}/app`,
    redisUrl: `redis://127.0.0.1:${input.redisPort}`,
  };
}

/** Bash that puts the wanted Node.js first in PATH when the sandbox image has it under /opt/node/<major>. */
export function nodePathScript(version: string): string {
  const major = version.split(".")[0] ?? "";
  if (!/^\d{1,2}$/.test(major)) return "";
  return `if [ -d /opt/node/${major}/bin ]; then export PATH="/opt/node/${major}/bin:$PATH"; else echo "Node.js ${major} is not in this sandbox; using $(node --version 2>/dev/null || echo none)." >> "$BS_DIR/logs/services.log"; fi`;
}
