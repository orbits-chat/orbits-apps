// SPDX-License-Identifier: Apache-2.0
// Poll: "@Poll Lunch? | Kimbap | Pizza | Gukbap". Buttons vote (click again to take the vote back), the message
// updates live, and its author closes it. Add "anonymous" to show counts only.

export default {
  id: 'poll', name: 'Poll', emoji: '📊', categories: ['productivity'],
  description: 'Quick polls with buttons and live results.',
  help: `<p>Mention it with a question and options: <b>@Poll</b> Lunch? | Kimbap | Pizza | Gukbap. Options can also go on separate
    lines, or after the question separated by commas. Add <code>anonymous</code> to hide who voted, or make that the default in app settings.</p>`,
  settingsFields: [{ key: 'anonymousByDefault', label: 'Hide voter names by default in new polls', type: 'checkbox', default: false }],

  async onMessage(bot, ev, said) {
    if (!(said.dm || said.mentioned)) return
    const poll = parse(said.text)
    const threadRootSeq = said.threadRoot
    if (!poll) return bot.send(ev.conversationId, 'Write a question and 2 to 10 options: @Poll Lunch? | Kimbap | Pizza', { threadRootSeq: threadRootSeq === '0' && !said.dm ? ev.seq : threadRootSeq })
    Object.assign(poll, { anonymous: poll.anonymous || bot.settings.anonymousByDefault === true, creator: ev.senderId, votes: {}, closed: false })
    const seq = await bot.send(ev.conversationId, await render(bot, poll), { threadRootSeq, blocks: blocks(poll) })
    bot.state.set(`poll:${ev.conversationId}:${seq}`, poll)
  },

  async onAction(bot, ev, action) {
    const key = `poll:${ev.conversationId}:${action.targetSeq}`
    const poll = bot.state.get(key)
    if (!poll || poll.closed) return
    if (action.actionId.startsWith('vote:')) { // action ids are unique per message: one per option
      const choice = Number(action.value)
      if (poll.votes[ev.senderId] === choice) delete poll.votes[ev.senderId]
      else poll.votes[ev.senderId] = choice
    } else if (action.actionId === 'close') {
      if (ev.senderId !== poll.creator && !(await bot.isAdmin(ev.senderId))) return
      poll.closed = true
    } else return
    bot.state.set(key, poll)
    await bot.edit(ev.conversationId, action.targetSeq, { text: await render(bot, poll), ...(!poll.closed && { blocks: blocks(poll) }) })
  },
}

export function parse(text) {
  let t = (text ?? '').trim()
  const anonymous = /\b(anonymous|anon)\b|익명|匿名|anonym\b/i.test(t)
  t = t.replace(/\b(anonymous|anon)\b|익명|匿名|anonym\b/gi, '').trim()
  let parts = t.includes('|') ? t.split('|') : t.includes('\n') ? t.split('\n') : null
  if (!parts) {
    const q = t.indexOf('?')
    if (q < 0) return null
    parts = [t.slice(0, q + 1), ...t.slice(q + 1).split(',')]
  }
  parts = parts.map(s => s.trim()).filter(Boolean)
  const [question, ...options] = parts
  if (!question || options.length < 2 || options.length > 10) return null
  return { question, options: options.map(o => o.slice(0, 75)), anonymous }
}

async function render(bot, poll) {
  const counts = poll.options.map((_, i) => Object.values(poll.votes).filter(v => v === i).length)
  const total = counts.reduce((a, b) => a + b, 0)
  const lines = [`📊 **${poll.question}**`]
  for (const [i, option] of poll.options.entries()) {
    const bar = '█'.repeat(total ? Math.round(10 * counts[i] / total) : 0).padEnd(10, '░')
    let line = `${bar} ${option}: ${counts[i]}`
    if (!poll.anonymous && counts[i]) {
      const names = []
      for (const [user, v] of Object.entries(poll.votes)) if (v === i) names.push((await bot.user(user)).name)
      line += ` (${names.join(', ')})`
    }
    lines.push(line)
  }
  lines.push(`${total} vote${total === 1 ? '' : 's'}${poll.anonymous ? ' · anonymous' : ''}${poll.closed ? ' · closed' : ''}`)
  return lines.join('\n')
}

function blocks(poll) {
  return [...poll.options.map((o, i) => ({ button: { actionId: `vote:${i}`, label: o, value: String(i) } })),
    { button: { actionId: 'close', label: 'Close poll', value: 'close', style: 'DANGER' } }]
}
