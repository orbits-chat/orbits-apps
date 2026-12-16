// SPDX-License-Identifier: Apache-2.0
// Kindness: anonymous letters and public kudos.
//   DM "letter @minji thank you for ..." → Minji gets it from "an anonymous colleague", can reply (and the writer
//   can answer back, still anonymous) or report it to the workspace admins.
//   "kudos @minji great demo!" (DM or mention) → a card in #kudos; "kudos top" shows this month's ranking.
// Anonymous means anonymous to the recipient: the app's operator and the orbits server can tell who sent a letter.
import { ask } from '../core/llm.mjs'
import { randomId } from '../core/orbits.mjs'

const MODERATION = `You check a short message one colleague sends another anonymously. Answer "block" if it is harassment,
a threat, or insulting; otherwise "ok". One word.`

export default {
  id: 'kindness', name: 'Kindness', emoji: '💌', usesModel: true, categories: ['culture'],
  description: 'Anonymous thank-you letters and public kudos cards, with a monthly ranking.',
  help: `<p>In a DM with Kindness: <code>letter @name your message</code> sends it anonymously; <code>kudos @name your message</code> posts a
    kudos card in #kudos (also as a mention in any channel); <code>kudos top</code> shows this month's ranking.
    Letters can be answered and reported. "Anonymous" means anonymous to the recipient: the admins of this app can tell who wrote it.</p>`,
  settingsFields: [
    { key: 'kudosChannel', label: 'Channel for kudos cards', default: 'kudos', placeholder: 'kudos' },
    { key: 'dailyLimit', label: 'Letters per person per day', default: '5' },
    { key: 'moderate', label: 'Check letters with the language model before delivering them', type: 'checkbox', default: false },
  ],

  async onMessage(bot, ev, said) {
    const me = ev.senderId
    // A reply the user is writing to a letter they clicked "Reply" on.
    const replyTo = said.dm && bot.state.get(`reply:${me}`)
    if (replyTo && !COMMAND.test(said.text)) {
      bot.state.set(`reply:${me}`, null)
      return deliver(bot, ev, { to: replyTo.to, text: said.text, root: replyTo.root, anonymous: replyTo.anonymous })
    }
    if (!(said.dm || said.mentioned)) return
    const where = { threadRootSeq: said.dm ? '0' : (said.threadRoot !== '0' ? said.threadRoot : ev.seq) }
    const m = /^(letter|편지|kudos|칭찬)(?:\s+(.*))?$/isu.exec(said.text)
    if (m) m[2] ??= ''
    if (!m) return bot.send(ev.conversationId, 'Send "letter @name message" (anonymous, in a DM with me), "kudos @name message", or "kudos top".', where)
    const kind = /^(letter|편지)$/i.test(m[1]) ? 'letter' : 'kudos'
    if (kind === 'kudos' && /^(top|ranking|순위)(?![\p{L}\p{N}])/iu.test(m[2].trim())) return bot.send(ev.conversationId, await ranking(bot), where)

    const target = await recipient(bot, said, m[2])
    if (!target) return bot.send(ev.conversationId, `Who is it for? Mention them: ${m[1]} @name message`, where)
    if (target.user.isBot || target.user.id === me) return bot.send(ev.conversationId, 'Send it to a colleague (not yourself, not a bot).', where)
    if (!target.text) return bot.send(ev.conversationId, 'Add a message after the name.', where)

    if (kind === 'kudos') return kudos(bot, ev, target, where)
    if (!said.dm) {
      return bot.send(ev.conversationId, 'Letters are anonymous, so send them in a DM with me, not here.', where)
    }
    return deliver(bot, ev, { to: target.user.id, text: target.text, anonymous: true })
  },

  async onAction(bot, ev, action) {
    const letter = bot.state.get(`letter:${action.value}`)
    if (!letter || letter.to !== ev.senderId) return
    if (action.actionId === 'reply') {
      // The anonymous writer stays anonymous; the recipient was never anonymous to them.
      bot.state.set(`reply:${ev.senderId}`, { to: letter.from, root: letter.root, anonymous: ev.senderId === letter.anonymousAuthor })
      return bot.send(ev.conversationId, '✍️ Write your reply as your next message here.')
    }
    if (action.actionId === 'report') {
      for (const admin of await bot.workspaceAdmins()) {
        await bot.dm(admin, [`🚩 `, { userId: ev.senderId, name: (await bot.user(ev.senderId)).name }, ` reported an anonymous letter they received:\n\n> ${letter.text.replace(/\n/g, '\n> ')}\n\nLetter ${letter.id}. Its writer is not shown here.`])
      }
      return bot.send(ev.conversationId, 'Reported to the workspace admins. Thank you.')
    }
  },
}

async function recipient(bot, said, rest) {
  let userId = said.mentions[0]
  let text = rest
  if (!userId) {
    const h = /@([a-z0-9_.-]{2,32})/i.exec(rest)
    const u = h && await bot.byHandle(h[1].toLowerCase())
    if (!u) return null
    userId = u.id
    text = rest.replace(h[0], '')
  }
  const user = await bot.user(userId)
  text = text.replace(new RegExp(`^\\s*@?${escapeRe(user.name)}`), '').trim() // the mention's own label, as the client inserted it
  return { user, text }
}

async function deliver(bot, ev, { to, text, root, anonymous }) {
  const from = ev.senderId
  const today = new Date().toISOString().slice(0, 10)
  const sent = bot.state.get(`sent:${from}:${today}`) ?? 0
  if (sent >= Number(bot.settings.dailyLimit || 5)) return bot.send(ev.conversationId, 'That is all the letters for today. Try again tomorrow.')
  if (bot.settings.moderate && bot.llm) {
    const verdict = await ask(bot.llm, [{ role: 'system', content: MODERATION }, { role: 'user', content: text }]).catch(() => 'ok')
    if (/block/i.test(verdict)) return bot.send(ev.conversationId, 'This letter was not delivered: it reads as hurtful. Please rephrase it.')
  }
  const id = randomId()
  const letter = { id, from, to, text, root: root ?? id, at: Date.now(), anonymousAuthor: anonymous ? from : (root ? bot.state.get(`letter:${root}`)?.anonymousAuthor : null) }
  bot.state.set(`letter:${id}`, letter)
  bot.state.set(`sent:${from}:${today}`, sent + 1)
  const quoted = '> ' + text.replace(/\n/g, '\n> ')
  const head = anonymous ? ['💌 An anonymous colleague wrote to you:\n\n'] : ['💌 ', { userId: from, name: (await bot.user(from)).name }, ' replied to your letter:\n\n']
  await bot.dm(to, [...head, quoted], { blocks: [
    { button: { actionId: 'reply', label: 'Reply', value: id, style: 'PRIMARY' } },
    { button: { actionId: 'report', label: 'Report', value: id, style: 'DANGER' } },
  ] })
  return bot.send(ev.conversationId, anonymous
    ? `Delivered anonymously to ${(await bot.user(to)).name}. If they reply, you will get it here.`
    : `Delivered to the writer.`)
}

async function kudos(bot, ev, target, where) {
  const name = (bot.settings.kudosChannel || 'kudos').replace(/^#/, '').trim()
  const channel = await channelNamed(bot, name)
  const giver = { userId: ev.senderId, name: (await bot.user(ev.senderId)).name }
  // Both should see the card: a new #kudos has nobody in it yet.
  const members = new Set(await bot.members(channel))
  const missing = [ev.senderId, target.user.id].filter(u => !members.has(u))
  if (missing.length) await bot.request({ addMembers: { conversationId: channel, userIds: missing } })
  await bot.send(channel, ['🎉 Kudos to ', { userId: target.user.id, name: target.user.name }, ' from ', giver, `\n> ${target.text.replace(/\n/g, '\n> ')}`])
  const list = bot.state.get('kudos') ?? []
  list.push({ from: ev.senderId, to: target.user.id, at: Date.now() })
  bot.state.set('kudos', list.slice(-5000))
  if (channel !== ev.conversationId) await bot.send(ev.conversationId, `Posted in #${name} 🎉`, where)
}

/** The kudos channel, joined (or created) if needed. */
async function channelNamed(bot, name) {
  const found = (await bot.request({ listChannels: { workspaceId: bot.workspaceId, query: name, limit: 50 } })).conversations.conversations ?? []
  const exact = found.find(c => c.name === name)
  if (exact) {
    if (!(await bot.conversation(exact.id))) { await bot.request({ joinChannel: { conversationId: exact.id } }); bot.cache.conversations.set(exact.id, exact) }
    return exact.id
  }
  const created = (await bot.request({ createConversation: { workspaceId: bot.workspaceId, kind: 'CHANNEL', name } })).conversations.conversations[0]
  bot.cache.conversations.set(created.id, created)
  return created.id
}

async function ranking(bot) {
  const month = new Date().toISOString().slice(0, 7)
  const counts = new Map()
  for (const k of bot.state.get('kudos') ?? []) if (new Date(k.at).toISOString().startsWith(month)) counts.set(k.to, (counts.get(k.to) ?? 0) + 1)
  if (!counts.size) return 'No kudos yet this month. Be the first: kudos @name message'
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 10)
  const lines = [`🏆 Kudos in ${month}`]
  for (const [i, [user, n]] of top.entries()) lines.push(`${i + 1}. ${(await bot.user(user)).name}: ${n}`)
  return lines.join('\n')
}

// Word ends by Unicode letters: \b is ASCII-only, so it never ends a Korean word.
export const COMMAND = /^(letter|kudos|편지|칭찬)(?![\p{L}\p{N}])/iu
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
