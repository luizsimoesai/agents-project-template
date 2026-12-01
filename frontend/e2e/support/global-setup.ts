import { resetDatabase } from "./db"

/**
 * Playwright launches the webServers before globalSetup, and the API needs
 * its database to start, so `make e2e` recreates the E2E Postgres first
 * (scripts/e2e-up.sh db). Here we only empty it, so every run starts from a
 * fresh install even when servers are reused.
 */
export default async function globalSetup() {
  resetDatabase()
}
