// SPDX-License-Identifier: Apache-2.0
// orbits apps: first-party marketplace apps in one process. Each app has its own manifest, installations and state.
import { config } from './core/config.mjs'
import { installations } from './core/store.mjs'
import { Bot } from './core/orbits.mjs'
import { links, startWeb } from './core/web.mjs'
import summary from './apps/summary.mjs'
import checkin from './apps/checkin.mjs'
import kindness from './apps/kindness.mjs'
import ask from './apps/ask.mjs'
import poll from './apps/poll.mjs'

const available = { summary, checkin, kindness, ask, poll }
const apps = config.apps.map(id => available[id] ?? fail(`unknown app "${id}" in APPS`))
const bots = new Map() // "app server workspace" -> Bot

/** Wraps an app with what every app does: the "settings" command for workspace admins. */
function withCommon(app) {
  return {
    ...app,
    async onMessage(bot, ev, said) {
      if ((said.dm || said.mentioned) && /^(settings|설정|einstellungen|設定)$/i.test(said.text) && (app.usesModel || app.settingsFields)) {
        if (!(await bot.isAdmin(ev.senderId))) return bot.send(ev.conversationId, 'Only workspace admins can change my settings.', { threadRootSeq: said.threadRoot })
        await bot.dm(ev.senderId, `⚙️ ${app.name} settings for this workspace (the link works for 7 days): ${links(app).settingsUrl(bot, ev.senderId)}`)
        return said.dm ? undefined : bot.send(ev.conversationId, 'I sent you the settings link in a DM.', { threadRootSeq: said.threadRoot === '0' ? ev.seq : said.threadRoot })
      }
      return app.onMessage?.(bot, ev, said)
    },
  }
}

function run(app, installation, { reconnect = true } = {}) {
  const key = `${app.id} ${installation.server} ${installation.workspace}`
  const current = bots.get(key)
  if (current && !reconnect) { current.installation = installation; return current } // settings changed
  current?.stop()
  const bot = new Bot(withCommon(app), installation, links(app))
  bots.set(key, bot)
  bot.connect()
  return bot
}

for (const app of apps) for (const i of installations.all(app.id)) run(app, i)
startWeb(apps, { onInstalled: run })

// Scheduled work (check-ins, reminders): every 30 seconds, each running installation of an app with onTick.
setInterval(() => {
  for (const bot of bots.values()) {
    if (bot.stopped) { bots.delete(`${bot.app.id} ${bot.installation.server} ${bot.installation.workspace}`); continue }
    if (bot.app.onTick && bot.ws?.readyState === WebSocket.OPEN) bot.app.onTick(bot, new Date()).catch(e => console.error(`${bot.app.id} tick:`, e))
  }
}, Number(process.env.TICK_MS ?? 30_000))

function fail(msg) { console.error(msg); process.exit(1) }
