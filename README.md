# orbits apps

**English** · [한국어](README.ko.md) · [Deutsch](README.de.md) · [日本語](README.ja.md)

First-party marketplace apps for [orbits](https://github.com/orbits-chat/orbits), in one process:

| App | What it does | Model |
|---|---|---|
| 📝 **Summary** | `@Summary` in a thread or channel (`24h`, `3d`, `300`): summary, decisions, action items, open questions, streamed into a thread | yes |
| ☀️ **Check-in** | `@Check-in setup 09:30 Asia/Seoul mon-fri`: asks every channel member by DM, posts the answers when all answered or after two hours, with a themes-and-blockers summary | optional |
| 💌 **Kindness** | `letter @name ...` in a DM: an anonymous letter that can be answered and reported. `kudos @name ...`: a card in #kudos, and `kudos top` | optional (moderation) |
| 🔎 **Ask** | `@Ask what did we decide about ...?`: searches the conversations it is in and answers with numbered sources, never quoting anything the readers could not read | yes |
| 📊 **Poll** | `@Poll Lunch? \| Kimbap \| Pizza` (add `anonymous`): button votes, live results, closed by its author | no |

Each app is a marketplace app ([docs/marketplace.md](https://github.com/orbits-chat/orbits/blob/main/docs/marketplace.md)):
it serves a manifest, **registers itself on any orbits server** it is installed on (signed with its Ed25519 key), and
installs through the server's consent screen. Every installation is a bot in one workspace. All five apps have a settings page:
workspace admins can open it from **Apps → App catalog → Open app settings**, or ask the bot for `settings`.
Summary and Ask configure a model; Check-in and Kindness also expose their app options. Poll can hide voter names
by default in new polls without changing existing polls. Model settings use OpenAI-compatible Chat Completions APIs
(OpenAI, Anthropic, OpenRouter, Ollama, vLLM). Keys are stored encrypted.

## Two ways to run it

- **Hosted (global):** `https://orbits-apps.startupme.me`, listed in the global index. An orbits server admin offers them
  under Server › Apps › Marketplace; workspace admins install them from their workspace's Apps tab.
- **Self-hosted:** run the image next to your server, so conversations go nowhere but your model:

  ```yaml
  # next to orbits in docker-compose.yml, behind the same proxy at https://chat.example.com/apps
  apps:
    image: ghcr.io/orbits-chat/orbits-apps:latest
    environment:
      PUBLIC_URL: https://chat.example.com/apps
      ORBITS_SERVERS: https://chat.example.com               # only this server may install
      ORBITS_SERVER_API: https://chat.example.com=http://orbits:8080
      LLM_BASE_URL: http://vllm:8000/v1                     # optional default model for every workspace
      LLM_MODEL: your-model
    volumes: [apps:/data]
  ```

  and on the orbits server `ORBITS_SERVER_APPS=https://chat.example.com/apps/summary/manifest.json,...` offers them at
  start.

## Settings

| Variable | Default | |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:3000` | where browsers and orbits servers reach the apps (may include a path) |
| `APPS` | all five | `summary,checkin,kindness,ask,poll` |
| `DATA_DIR` | `./data` (`/data` in the image) | SQLite database, signing key, sealing key: keep it and back it up |
| `SIGNING_KEY`, `SECRET_KEY` | generated in `DATA_DIR` | the Ed25519 private key (PEM) and the 32-byte sealing key (base64), if you keep them in a secret manager instead |
| `ORBITS_SERVERS` | any | comma-separated servers allowed to install (self-hosting) |
| `ORBITS_SERVER_API` | none | `public URL=internal URL` pairs, for servers reached on a private network (these servers may resolve to private addresses) |
| `ALLOW_PRIVATE_SERVERS` | `false` | allow http and private addresses for orbits servers (development) |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | none | default model for installations without their own |
| `CATALOG_FILE` | none | a global index served at `/catalog.json` (the hosted deployment publishes `orbits-marketplace`'s build) |

## Develop

Node 22.13+, no dependencies.

```sh
npm test               # unit tests
./test/e2e.sh          # a fresh orbits server (../orbits), the apps and a fake model: installs all five through
                       # the marketplace flow and uses each one
npm start              # run locally (PUBLIC_URL=http://localhost:3000, ALLOW_PRIVATE_SERVERS=true for a local server)
```

Layout: `src/core` (config, storage, keys, the orbits connection, the web side, the model), `src/apps` (one file each).
An app is an object with `id`, `name`, `description`, and `onMessage`, `onAction`, `onTick` as it needs.

License: [Apache-2.0](LICENSE). Copyright 2026 Startup Meme Lab.
