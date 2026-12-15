# space apps

First-party marketplace apps for [space](https://github.com/startup-meme-lab/space-new-backend), in one process:

| App | What it does | Model |
|---|---|---|
| 📝 **Summary** | `@Summary` in a thread or channel (`24h`, `3d`, `300`): summary, decisions, action items, open questions, streamed into a thread | yes |
| ☀️ **Check-in** | `@Check-in setup 09:30 Asia/Seoul mon-fri`: asks every channel member by DM, posts the answers when all answered or after two hours, with a themes-and-blockers summary | optional |
| 💌 **Kindness** | `letter @name ...` in a DM: an anonymous letter that can be answered and reported. `kudos @name ...`: a card in #kudos, and `kudos top` | optional (moderation) |
| 🔎 **Ask** | `@Ask what did we decide about ...?`: searches the conversations it is in and answers with numbered sources, never quoting anything the readers could not read | yes |
| 📊 **Poll** | `@Poll Lunch? \| Kimbap \| Pizza` (add `anonymous`): button votes, live results, closed by its author | no |

Each app is a marketplace app ([docs/marketplace.md](https://github.com/startup-meme-lab/space-new-backend/blob/main/docs/marketplace.md)):
it serves a manifest, **registers itself on any space server** it is installed on (signed with its Ed25519 key), and
installs through the server's consent screen. Every installation is a bot in one workspace. Workspace admins say
`settings` to the app to get a settings link: there they set **their own model** (any OpenAI-compatible Chat
Completions API: OpenAI, Anthropic, OpenRouter, Ollama, vLLM) and the app's options. Keys are stored encrypted.

## Two ways to run it

- **Hosted (global):** `https://space-apps.startupme.me`, listed in the global index. A space server admin offers them
  under Server › Apps › Marketplace; workspace admins install them from their workspace's Apps tab.
- **Self-hosted:** run the image next to your server, so conversations go nowhere but your model:

  ```yaml
  # next to space in docker-compose.yml, behind the same proxy at https://chat.example.com/apps
  apps:
    image: ghcr.io/startup-meme-lab/space-apps:latest
    environment:
      PUBLIC_URL: https://chat.example.com/apps
      SPACE_SERVERS: https://chat.example.com               # only this server may install
      SPACE_SERVER_API: https://chat.example.com=http://space:8080
      LLM_BASE_URL: http://vllm:8000/v1                     # optional default model for every workspace
      LLM_MODEL: your-model
    volumes: [apps:/data]
  ```

  and on the space server `SPACE_SERVER_APPS=https://chat.example.com/apps/summary/manifest.json,...` offers them at
  start.

## Settings

| Variable | Default | |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:3000` | where browsers and space servers reach the apps (may include a path) |
| `APPS` | all five | `summary,checkin,kindness,ask,poll` |
| `DATA_DIR` | `./data` (`/data` in the image) | SQLite database, signing key, sealing key: keep it and back it up |
| `SIGNING_KEY`, `SECRET_KEY` | generated in `DATA_DIR` | the Ed25519 private key (PEM) and the 32-byte sealing key (base64), if you keep them in a secret manager instead |
| `SPACE_SERVERS` | any | comma-separated servers allowed to install (self-hosting) |
| `SPACE_SERVER_API` | none | `public URL=internal URL` pairs, for servers reached on a private network |
| `ALLOW_PRIVATE_SERVERS` | `false` | allow http and private addresses for space servers (development) |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | none | default model for installations without their own |
| `CATALOG_FILE` | none | a global index served at `/catalog.json` (the hosted deployment publishes `space-marketplace`'s build) |

## Develop

Node 22.13+, no dependencies.

```sh
npm test               # unit tests
./test/e2e.sh          # a fresh space server (../space-new-backend), the apps and a fake model: installs all five through
                       # the marketplace flow and uses each one
npm start              # run locally (PUBLIC_URL=http://localhost:3000, ALLOW_PRIVATE_SERVERS=true for a local server)
```

Layout: `src/core` (config, storage, keys, the space connection, the web side, the model), `src/apps` (one file each).
An app is an object with `id`, `name`, `description`, and `onMessage`, `onAction`, `onTick` as it needs.

License: [Apache-2.0](LICENSE). Copyright 2026 Startup Meme Lab.
