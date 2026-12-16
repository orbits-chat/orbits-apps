// SPDX-License-Identifier: Apache-2.0
// Storage: one SQLite file. Per app and orbits server, the client credentials this app registered there; per
// installation (app, server, workspace), the bot token and the workspace's settings; and small JSON state per app.
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { config } from './config.mjs'
import { seal, open } from './keys.mjs'

mkdirSync(config.dataDir, { recursive: true, mode: 0o700 })
const db = new DatabaseSync(`${config.dataDir}/orbits-apps.db`)
db.exec(`
  pragma journal_mode = wal;
  create table if not exists registrations (app text, server text, client_id text, client_secret text, primary key (app, server));
  create table if not exists installations (app text, server text, workspace text, bot_user text, token text, installer text,
    settings text, created_at integer, primary key (app, server, workspace));
  create table if not exists state (app text, server text, workspace text, key text, value text, primary key (app, server, workspace, key));
`)

export const registrations = {
  get: (app, server) => db.prepare('select client_id clientId, client_secret clientSecret from registrations where app = ? and server = ?').get(app, server),
  put: (app, server, clientId, clientSecret) =>
    db.prepare('insert or replace into registrations values (?, ?, ?, ?)').run(app, server, clientId, seal(clientSecret)),
}


/** client_secret is sealed at rest, like tokens and settings. */
export function registration(app, server) {
  const r = registrations.get(app, server)
  return r && { clientId: r.clientId, clientSecret: open(r.clientSecret) }
}

export const installations = {
  all: app => db.prepare('select * from installations where app = ?').all(app).map(row),
  get: (app, server, workspace) => row(db.prepare('select * from installations where app = ? and server = ? and workspace = ?').get(app, server, workspace)),
  put: (i) => db.prepare('insert or replace into installations values (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(i.app, i.server, i.workspace, i.botUser, seal(i.token), i.installer, seal(JSON.stringify(i.settings ?? {})), i.createdAt ?? Date.now()),
  settings: (i, settings) => db.prepare('update installations set settings = ? where app = ? and server = ? and workspace = ?')
    .run(seal(JSON.stringify(settings)), i.app, i.server, i.workspace),
  remove: (i) => db.prepare('delete from installations where app = ? and server = ? and workspace = ? and bot_user = ?').run(i.app, i.server, i.workspace, i.botUser),
}
function row(r) {
  return r && { app: r.app, server: r.server, workspace: r.workspace, botUser: r.bot_user, token: open(r.token), installer: r.installer,
    settings: JSON.parse(open(r.settings) || '{}'), createdAt: r.created_at }
}

/** JSON state of one installation, per key. */
export function stateOf(i) {
  return {
    get: key => JSON.parse(db.prepare('select value from state where app = ? and server = ? and workspace = ? and key = ?').get(i.app, i.server, i.workspace, key)?.value ?? 'null'),
    set: (key, value) => value == null
      ? db.prepare('delete from state where app = ? and server = ? and workspace = ? and key = ?').run(i.app, i.server, i.workspace, key)
      : db.prepare('insert or replace into state values (?, ?, ?, ?, ?)').run(i.app, i.server, i.workspace, key, JSON.stringify(value)),
    keys: prefix => db.prepare('select key from state where app = ? and server = ? and workspace = ? and key like ?').all(i.app, i.server, i.workspace, `${prefix}%`).map(r => r.key),
  }
}
