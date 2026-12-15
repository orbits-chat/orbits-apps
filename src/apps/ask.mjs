// SPDX-License-Identifier: Apache-2.0
// Ask: answers questions from what was said in the workspace, with numbered sources. It searches with space's own
// search (GET /v1/search) and only ever quotes conversations everyone who can read the answer can read too.
import { ask } from '../core/llm.mjs'

const QUERIES = `Write up to three short search queries (a few keywords each, in the language of the question) that would find
chat messages answering the question. One per line, nothing else.`
const ANSWER = `Answer the question using only the numbered chat messages. Cite them like [1]. If they do not answer it, say so
plainly and suggest who or where to ask. Answer in the language of the question, briefly.`

export default {
  id: 'ask', name: 'Ask', emoji: '🔎', usesModel: true, categories: ['ai', 'knowledge'],
  description: 'Answers questions from past conversations, citing the messages it used.',
  help: `<p>Ask in a DM or mention it: <b>@Ask</b> what did we decide about the launch date? It searches the conversations it is in
    (add it to the channels that should be searchable) and answers with sources. In a channel it only cites public channels
    and that channel; in a DM, conversations you are in.</p>`,

  async onMessage(bot, ev, said) {
    if (!(said.dm || said.mentioned)) return
    const question = said.text
    const replyRoot = said.threadRoot !== '0' ? said.threadRoot : (said.dm ? '0' : ev.seq)
    if (question.length < 3) return bot.send(ev.conversationId, 'Ask me a question, e.g. "what did we decide about the launch date?"', { threadRootSeq: replyRoot })
    if (!bot.llm) return bot.send(ev.conversationId, bot.links.needsModel(bot), { threadRootSeq: replyRoot })

    const queries = [question, ...(await ask(bot.llm, [{ role: 'system', content: QUERIES }, { role: 'user', content: question }]).catch(() => ''))
      .split('\n').map(s => s.replace(/^[\s\-*\d.]+/, '').trim()).filter(s => s.length > 1).slice(0, 3)]
    const hits = new Map()
    const search = async q => {
      const r = await bot.rest('GET', `/v1/search?workspace_id=${bot.workspaceId}&limit=8&query=${encodeURIComponent(q)}`).catch(() => ({}))
      for (const h of r.hits ?? []) hits.set(`${h.event.conversationId}:${h.event.seq}`, h)
    }
    for (const q of queries) await search(q)
    // Search needs every word of a query in one message; with little found, try the queries' words one by one.
    if (hits.size < 3) for (const word of keywords(queries.slice(1).join(' ') || question)) await search(word)
    const readable = []
    for (const h of hits.values()) {
      if (h.event.conversationId === ev.conversationId && h.event.seq === ev.seq) continue
      if (await mayQuote(bot, h.event.conversationId, ev, said)) readable.push(h)
      if (readable.length === 12) break
    }
    if (!readable.length) return bot.send(ev.conversationId, 'I found nothing about that in the conversations I can quote here. Add me to the channels that should be searchable.', { threadRootSeq: replyRoot })

    const sources = []
    for (const [i, h] of readable.entries()) {
      const conv = await bot.conversation(h.event.conversationId)
      const where = conv?.kind === 'DM' ? 'a DM' : `#${conv?.name ?? 'conversation'}`
      const when = new Date(Number(h.event.createdAt)).toISOString().slice(0, 10)
      sources.push({ label: `[${i + 1}] ${where} · ${when} · ${(await bot.user(h.event.senderId)).name}`, text: h.content?.text ?? '' })
    }
    await bot.answer(ev.conversationId, replyRoot, [
      { role: 'system', content: ANSWER },
      { role: 'user', content: `Question: ${question}\n\nMessages:\n${sources.map(s => `${s.label}: ${s.text.slice(0, 800)}`).join('\n')}` },
    ], { suffix: '\n\n' + sources.map(s => s.label).join('\n') })
  },
}

const STOP = new Set(['what', 'when', 'where', 'who', 'why', 'how', 'did', 'does', 'the', 'and', 'for', 'about', 'with', 'that', 'this', 'was', 'were', 'are', 'our', 'you', 'we'])

/** Distinct words worth searching on their own, longest first, at most five. */
export function keywords(text) {
  return [...new Set(text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 2 && !STOP.has(w)))].sort((a, b) => b.length - a.length).slice(0, 5)
}

/** Quoting a message must not show it to anyone who could not read it already. */
async function mayQuote(bot, conversationId, ev, said) {
  if (conversationId === ev.conversationId) return true
  const conv = await bot.conversation(conversationId)
  if (!conv || conv.e2ee) return false
  if (said.dm) return (await bot.members(conversationId)).includes(ev.senderId) // asked privately: what the asker can read
  return conv.kind === 'CHANNEL' // asked in public: public channels, which every workspace member can join and read
}
