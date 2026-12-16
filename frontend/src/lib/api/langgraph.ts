import { Client } from "@langchain/langgraph-sdk"
import { authFetch, LANGGRAPH_URL } from "./client"

/**
 * SDK client for Aegra's LangGraph API. It holds no token: `authFetch` reads the
 * current one on every request and renews it on a 401. No key, or the SDK would
 * look for one in the environment. No automatic retries: repeating a request
 * that starts a run would start it twice.
 */
export const langgraphClient = new Client({
  apiUrl: LANGGRAPH_URL,
  apiKey: null,
  callerOptions: {
    maxRetries: 0,
    fetch: (input: string | URL, init?: RequestInit) => authFetch(input, init),
  },
})
