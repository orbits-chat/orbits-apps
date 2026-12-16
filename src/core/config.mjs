// SPDX-License-Identifier: Apache-2.0
// Every setting is an environment variable; README.md lists them.
const env = process.env
const port = Number(env.PORT ?? 3000)

export const config = {
  port,
  publicUrl: (env.PUBLIC_URL ?? `http://localhost:${port}`).replace(/\/$/, ''), // where browsers and orbits servers reach us
  dataDir: env.DATA_DIR ?? './data',
  apps: (env.APPS ?? 'summary,checkin,kindness,ask,poll').split(',').map(s => s.trim()).filter(Boolean),
  // Development and self-hosting on a private network: allow http:// orbits servers and private addresses.
  allowPrivate: env.ALLOW_PRIVATE_SERVERS === 'true',
  // Self-hosted: only these orbits servers may install (comma-separated URLs). Empty: any server (global apps).
  servers: (env.ORBITS_SERVERS ?? '').split(',').map(s => s.trim().replace(/\/$/, '')).filter(Boolean),
  // Where to reach a server when the URL its users see is not reachable from here: "https://chat.x=http://orbits:8080,..."
  serverApi: Object.fromEntries((env.ORBITS_SERVER_API ?? '').split(',').map(s => s.trim()).filter(Boolean)
    .map(pair => pair.split('=').map(s => s.trim().replace(/\/$/, '')))),
  // Self-hosted default model; installations can set their own (bring your own key) in their settings page.
  llm: env.LLM_MODEL ? { baseUrl: (env.LLM_BASE_URL ?? 'https://api.openai.com/v1').replace(/\/$/, ''), apiKey: env.LLM_API_KEY ?? '', model: env.LLM_MODEL } : null,
  catalogFile: env.CATALOG_FILE ?? '', // served at /catalog.json: the global index this deployment publishes
}

/** The URL to call a server at, for the server URL its users see. */
export const apiOf = server => config.serverApi[server] ?? server
