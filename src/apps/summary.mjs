// SPDX-License-Identifier: Apache-2.0
// Summary: mention it in a thread (the thread) or a channel (the latest messages, or a window) and it writes what a
// colleague catching up needs: a summary, decisions, action items, open questions.
import { transcript } from '../core/orbits.mjs'

const PROMPT = `You summarize a team conversation for a colleague who is catching up.
Write in the language most of the conversation is in. Use these sections and leave out empty ones:
**Summary** (two to four sentences), **Decisions**, **Action items** (who → what, with any deadline), **Open questions**.
Be factual and brief; never invent anything that is not in the conversation.`

export default {
  id: 'summary', name: 'Summary', emoji: '📝', usesModel: true, categories: ['ai', 'productivity'],
  description: 'Summarizes a channel or thread: decisions, action items and open questions.',
  help: `<p>Mention <b>@Summary</b> in a thread to summarize the thread, or in a channel for its latest 100 messages.
    Choose a window: <code>@Summary 24h</code>, <code>@Summary 3d</code>, <code>@Summary 300</code> (messages).</p>`,

  async onMessage(bot, ev, said) {
    if (!said.mentioned) {
      if (said.dm) await bot.send(ev.conversationId, 'Add me to a channel and mention me there (or in a thread) to get a summary. Examples: "@Summary", "@Summary 24h".')
      return
    }
    const conv = ev.conversationId
    const inThread = said.threadRoot !== '0'
    const replyRoot = inThread ? said.threadRoot : ev.seq
    const window = inThread ? null : parseWindow(said.text)
    const events = (inThread ? await bot.thread(conv, said.threadRoot) : await recent(bot, conv, window))
      .filter(e => e.seq !== ev.seq && e.senderId !== bot.botId && e.plain?.message?.content?.text)
    if (!events.length) return bot.send(conv, 'There is nothing to summarize yet.', { threadRootSeq: replyRoot })
    const scope = inThread ? 'a thread' : window.since ? `the messages since ${new Date(window.since).toISOString()}` : `the latest ${events.length} messages`
    await bot.answer(conv, replyRoot, [
      { role: 'system', content: PROMPT },
      { role: 'user', content: `The conversation (${scope}), oldest first:\n\n${await transcript(bot, events)}` },
    ])
  },
}

/** "24h", "3d" → a time window; a number → that many messages; nothing → 100 messages. At most 500. */
export function parseWindow(text) {
  const time = /(\d+)\s*(h|d|시간|일)(?![a-z])/i.exec(text ?? '') // not \b: it is ASCII-only, so "3일" would not end a word
  if (time) return { count: 500, since: Date.now() - Number(time[1]) * (/^(h|시간)$/i.test(time[2]) ? 3600_000 : 86400_000) }
  const n = /(\d+)/.exec(text ?? '')
  return { count: Math.min(n ? Number(n[1]) : 100, 500), since: 0 }
}

async function recent(bot, conversationId, { count, since }) {
  const out = []
  let before = '0'
  while (out.length < count) {
    const r = (await bot.request({ getHistory: { conversationId, beforeSeq: before, limit: Math.min(200, count - out.length) } })).events
    const page = r.events ?? []
    if (!page.length) break
    out.unshift(...page.filter(e => Number(e.createdAt) >= since))
    if (Number(page[0].createdAt) < since || !r.hasMore) break
    before = page[0].seq
  }
  return out.slice(-count)
}
