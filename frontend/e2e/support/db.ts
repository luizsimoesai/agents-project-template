import { execFileSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..")

function psql(sql: string): string {
  return execFileSync(
    "docker",
    [
      "compose", "-f", "compose.e2e.yml", "-p", "agents-e2e",
      "exec", "-T", "postgres",
      "psql", "-v", "ON_ERROR_STOP=1", "-U", "backend", "-d", "backend", "-tAc", sql,
    ],
    { cwd: ROOT, encoding: "utf8" },
  )
}

/**
 * Back to a fresh install: no users, models, credentials, threads, runs,
 * checkpoints or user assistants; onboarding pending. Aegra's own system
 * assistants (created from aegra.json at startup) are kept.
 */
export function resetDatabase(): void {
  psql(`
    TRUNCATE users, llm_models, provider_credentials, thread, runs, crons,
             checkpoints, checkpoint_blobs, checkpoint_writes
             RESTART IDENTITY CASCADE;
    DELETE FROM assistant_versions WHERE assistant_id IN (SELECT assistant_id FROM assistant WHERE metadata->>'created_by' IS DISTINCT FROM 'system');
    DELETE FROM assistant WHERE metadata->>'created_by' IS DISTINCT FROM 'system';
    UPDATE app_settings SET onboarding_status = 'pending', onboarding_step = 'account';
  `)
}

export function query(sql: string): string {
  return psql(sql).trim()
}
