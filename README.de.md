# orbits apps

[English](README.md) · [한국어](README.ko.md) · **Deutsch** · [日本語](README.ja.md)

Offizielle Marktplatz-Apps für [orbits](https://github.com/orbits-chat/orbits/blob/main/README.de.md), in einem Prozess:

| App | Funktion | Modell nötig? |
|---|---|---|
| 📝 **Summary** | `@Summary` in einem Thread oder Kanal (`24h`, `3d`, `300`): streamt Zusammenfassung, Entscheidungen, Aufgaben und offene Fragen in einen Thread | ja |
| ☀️ **Check-in** | `@Check-in setup 09:30 Asia/Seoul mon-fri`: fragt alle Kanalmitglieder per Direktnachricht und veröffentlicht die Antworten, sobald alle geantwortet haben oder zwei Stunden vergangen sind, mit einer Zusammenfassung der Themen und Hindernisse | optional |
| 💌 **Kindness** | `letter @name ...` per Direktnachricht: anonymer Brief, auf den man antworten und den man melden kann. `kudos @name ...`: eine Karte in #kudos; außerdem `kudos top` | optional (Moderation) |
| 🔎 **Ask** | `@Ask what did we decide about ...?`: durchsucht Unterhaltungen, an denen die App teilnimmt, und antwortet mit nummerierten Quellen. Zitiert nichts, was die Lesenden nicht selbst lesen dürfen. | ja |
| 📊 **Poll** | `@Poll Lunch? \| Kimbap \| Pizza` (optional `anonymous` hinzufügen): Abstimmung per Schaltfläche, Live-Ergebnis, Abschluss durch den Autor | nein |

Jede App ist eine [Marktplatz-App](https://github.com/orbits-chat/orbits/blob/main/docs/marketplace.md): Sie stellt ein Manifest bereit, **registriert sich selbst** auf jedem orbits-Server, auf dem sie installiert wird (signiert mit ihrem Ed25519-Schlüssel), und wird über den Zustimmungsdialog des Servers installiert. Jede Installation ist ein Bot in genau einem Workspace. Workspace-Admins schicken der App `settings`, um einen Einstellungslink zu erhalten. Dort konfigurieren sie **ihr eigenes Modell** (jede OpenAI-kompatible Chat Completions API: OpenAI, Anthropic, OpenRouter, Ollama, vLLM) und die App-Optionen. Schlüssel werden verschlüsselt gespeichert.

## Zwei Betriebsarten

- **Gehostet (global):** `https://orbits-apps.startupme.me`, im globalen Index gelistet. Ein orbits-Server-Admin bietet die Apps unter Server › Apps › Marktplatz an; Workspace-Admins installieren sie über den Tab „Apps“ ihres Workspace.
- **Selbst gehostet:** Starte das Image neben deinem Server, damit Unterhaltungen nur an dein Modell gehen:

  ```yaml
  # Neben orbits in docker-compose.yml, hinter demselben Proxy unter https://chat.example.com/apps
  apps:
    image: ghcr.io/orbits-chat/orbits-apps:latest
    environment:
      PUBLIC_URL: https://chat.example.com/apps
      ORBITS_SERVERS: https://chat.example.com               # Nur dieser Server darf installieren
      ORBITS_SERVER_API: https://chat.example.com=http://orbits:8080
      LLM_BASE_URL: http://vllm:8000/v1                     # Optionales Standardmodell für alle Workspaces
      LLM_MODEL: your-model
    volumes: [apps:/data]
  ```

  Mit `ORBITS_SERVER_APPS=https://chat.example.com/apps/summary/manifest.json,...` bietet der orbits-Server die Apps beim Start an.

## Einstellungen

| Variable | Standard | Beschreibung |
|---|---|---|
| `PUBLIC_URL` | `http://localhost:3000` | URL, unter der Browser und orbits-Server die Apps erreichen (ein Pfad ist möglich) |
| `APPS` | alle fünf | `summary,checkin,kindness,ask,poll` |
| `DATA_DIR` | `./data` (`/data` im Image) | SQLite-Datenbank, Signatur- und Verschlüsselungsschlüssel: aufbewahren und sichern |
| `SIGNING_KEY`, `SECRET_KEY` | in `DATA_DIR` erzeugt | Privater Ed25519-Schlüssel (PEM) und 32-Byte-Verschlüsselungsschlüssel (Base64), falls du sie stattdessen in einem Secret-Manager verwaltest |
| `ORBITS_SERVERS` | alle | Kommagetrennte Liste der Server, die installieren dürfen (Self-Hosting) |
| `ORBITS_SERVER_API` | keine | Paare aus `öffentliche URL=interne URL` für Server in einem privaten Netzwerk |
| `ALLOW_PRIVATE_SERVERS` | `false` | HTTP und private Adressen für orbits-Server erlauben (Entwicklung) |
| `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL` | keine | Standardmodell für Installationen ohne eigenes Modell |
| `CATALOG_FILE` | keine | Globaler Index unter `/catalog.json` (die gehostete Version veröffentlicht den Build von `orbits-marketplace`) |

## Entwicklung

Node 22.13+, keine Abhängigkeiten.

```sh
npm test               # Unit-Tests
./test/e2e.sh          # Neuer orbits-Server (../orbits), Apps und ein simuliertes Modell:
                       # Installiert alle fünf über den Marktplatz und verwendet jede App
npm start              # Lokal starten (PUBLIC_URL=http://localhost:3000, ALLOW_PRIVATE_SERVERS=true für lokalen Server)
```

Aufbau: `src/core` für Konfiguration, Speicherung, Schlüssel, orbits-Verbindung, Web und Modell; `src/apps` mit einer Datei je App. Eine App ist ein Objekt mit `id`, `name`, `description` sowie bei Bedarf `onMessage`, `onAction` und `onTick`.

Lizenz: [Apache-2.0](LICENSE). Copyright 2026 Startup Meme Lab.
