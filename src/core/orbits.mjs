// SPDX-License-Identifier: Apache-2.0
// One installation of one app: a bot on one WebSocket to one orbits server (JSON subprotocol, app.proto, frame.proto).
import { apiOf } from './config.mjs'
import { installations, stateOf } from './store.mjs'
import { complete, modelOf } from './llm.mjs'

export class Bot {
  constructor(app, installation, links) {
    Object.assign(this, { app, installation, links, reqId: 0, pending: new Map(), backoff: 1000, stopped: false })
    this.api = apiOf(installation.server)
    this.botId = String(installation.botUser)
    this.workspaceId = String(installation.workspace)
    this.state = stateOf(installation)
    this.cache = { users: new Map(), conversations: new Map() }
    this.streams = new Map() // "conv:stream" -> AbortController
  }

  get settings() { return this.installation.settings ?? {} }
  get llm() { return modelOf(this.settings) }

  connect() {
    if (this.stopped) return
    const ws = this.ws = new WebSocket(this.api.replace(/^http/, 'ws') + '/v1/ws', 'orbits.v1.json')
    ws.onopen = async () => {
      try {
        await this.request({ auth: { token: this.installation.token, protocolVersion: 1 } })
        this.backoff = 1000
        console.log(`${this.app.id} ${this.installation.server} ws ${this.workspaceId}: connected`)
      } catch (e) { console.error(`${this.app.id}: auth failed: ${e.message}`) }
    }
    ws.onmessage = m => this.onFrame(JSON.parse(m.data))
    ws.onclose = e => {
      for (const p of this.pending.values()) p.reject(new Error('disconnected'))
      this.pending.clear()
      if (e.code === 1008) { // token revoked: uninstalled, reinstalled elsewhere, or the app suspended
        console.log(`${this.app.id} ${this.installation.server} ws ${this.workspaceId}: ${e.reason || 'token revoked'}; forgetting it`)
        installations.remove(this.installation)
        this.stopped = true
        return
      }
      if (this.stopped) return
      setTimeout(() => this.connect(), this.backoff)
      this.backoff = Math.min(this.backoff * 2, 30_000)
    }
  }

  stop() { this.stopped = true; this.ws?.close() }

  request(op) {
    if (this.ws?.readyState !== WebSocket.OPEN) return Promise.reject(new Error('not connected'))
    const reqId = String(++this.reqId)
    this.ws.send(JSON.stringify({ reqId, ...op }))
    return new Promise((resolve, reject) => this.pending.set(reqId, { resolve, reject })).then(f => {
      if (f.error) throw new Error(f.error.message)
      return f
    })
  }

  fire(op) { if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ reqId: '0', ...op })) }

  async rest(method, path, body) {
    const r = await fetch(this.api + path, { method, headers: { authorization: `Bearer ${this.installation.token}`, accept: 'application/json',
      ...(body && { 'content-type': 'application/json' }) }, body: body && JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(j.message ?? `${r.status}`)
    return j
  }

  onFrame(f) {
    if (f.reqId && f.reqId !== '0') { this.pending.get(f.reqId)?.resolve(f); this.pending.delete(f.reqId); return }
    if (f.conversationUpdated) this.cache.conversations.set(f.conversationUpdated.conversation.id, f.conversationUpdated.conversation)
    if (f.streamCancel) this.streams.get(`${f.streamCancel.conversationId}:${f.streamCancel.streamId}`)?.abort()
    for (const ev of f.events?.events ?? []) this.onEvent(ev).catch(e => console.error(`${this.app.id}:`, e))
  }

  async onEvent(ev) {
    if (ev.senderId === this.botId) return
    const plain = ev.plain
    if (!plain) return // E2EE: a bot that is no MLS member cannot read it
    if (plain.action) return this.app.onAction?.(this, ev, plain.action)
    if (!plain.message || plain.message.streamId) return
    const sender = await this.user(ev.senderId)
    if (sender.isBot) return // never talk to other bots: two of them would never stop
    const conv = await this.conversation(ev.conversationId)
    const said = this.addressed(ev, conv)
    return this.app.onMessage?.(this, ev, { ...said, conv, sender })
  }

  /** What was said to the bot: the text without its mention, and whether it was a DM or a mention. */
  addressed(ev, conv) {
    const content = ev.plain.message.content ?? {}
    const bytes = Buffer.from(content.text ?? '', 'utf8')
    const mine = (content.mentions ?? []).filter(m => m.userId === this.botId)
    let text = bytes
    for (const m of [...mine].sort((a, b) => (b.offset ?? 0) - (a.offset ?? 0))) {
      text = Buffer.concat([text.subarray(0, m.offset ?? 0), text.subarray((m.offset ?? 0) + (m.length ?? 0))])
    }
    return { text: text.toString('utf8').trim(), dm: conv?.kind === 'DM', mentioned: mine.length > 0,
      mentions: (content.mentions ?? []).filter(m => m.userId && m.userId !== this.botId).map(m => m.userId),
      threadRoot: ev.plain.message.threadRootSeq ?? '0' }
  }

  // ---- reading

  async conversation(id) {
    if (!this.cache.conversations.has(id)) {
      const r = await this.request({ listConversations: { workspaceId: this.workspaceId, limit: 500 } })
      for (const c of r.conversations.conversations ?? []) this.cache.conversations.set(c.id, c)
    }
    return this.cache.conversations.get(id)
  }

  /** { name, handle, isBot, scopes }, as this workspace shows them. */
  async user(id) {
    if (!this.cache.users.has(id)) {
      const m = await this.rest('GET', `/v1/workspaces/${this.workspaceId}/members/${id}`).catch(() => null)
      this.cache.users.set(id, { id, name: m?.profile?.displayName || m?.user?.displayName || m?.user?.handle || `user ${id}`,
        handle: m?.user?.handle ?? '', isBot: !!m?.user?.isBot, scopes: m?.scopes ?? [] })
    }
    return this.cache.users.get(id)
  }

  async isAdmin(userId) { return (await this.user(userId)).scopes.includes('workspace:admin') }

  async byHandle(handle) {
    const u = await this.rest('GET', `/v1/users/by-handle/${encodeURIComponent(handle)}`).catch(() => null)
    return u && { id: u.id, ...(await this.user(u.id)) }
  }

  async history(conversationId, limit = 100) {
    return (await this.request({ getHistory: { conversationId, limit } })).events.events ?? []
  }

  async thread(conversationId, rootSeq) {
    return (await this.request({ getThread: { conversationId, rootSeq, limit: 500 } })).events.events ?? []
  }

  async members(conversationId) {
    const out = []
    let after = '0'
    do {
      const r = (await this.request({ listConversationMembers: { conversationId, afterId: after, limit: 1000 } })).conversationMembers
      out.push(...(r.userIds ?? []))
      after = r.nextAfterId ?? '0'
    } while (after !== '0')
    return out
  }

  async workspaceAdmins() {
    const r = await this.rest('GET', `/v1/workspaces/${this.workspaceId}/members?limit=500`)
    return (r.members ?? []).filter(m => !m.user.isBot && (m.scopes ?? []).includes('workspace:admin')).map(m => m.user.id)
  }

  // ---- writing

  /** Posts a message. [text] is a string, or an array of strings and { userId, name } mentions placed where they stand. */
  async send(conversationId, text, { threadRootSeq = '0', blocks } = {}) {
    const content = { ...compose(text), ...(blocks && { blocks }) }
    const r = await this.request({ send: { conversationId, clientMsgId: randomId(), plain: { message: { content, threadRootSeq } } } })
    return r.sendResult.seq
  }

  async edit(conversationId, targetSeq, content) {
    await this.request({ send: { conversationId, clientMsgId: randomId(), plain: { edit: { targetSeq, content } } } })
  }

  /** The DM with [userId] (one per pair, D11), created if needed. */
  async dmWith(userId) {
    const c = (await this.request({ createConversation: { workspaceId: this.workspaceId, kind: 'DM', memberIds: [userId] } })).conversations.conversations[0]
    this.cache.conversations.set(c.id, c)
    return c.id
  }

  async dm(userId, text, options) { return this.send(await this.dmWith(userId), text, options) }

  /** Streams a model's answer into the conversation: THINKING, deltas, Stop aborts the model, the final text is stored. */
  async answer(conversationId, threadRootSeq, messages, { suffix = '' } = {}) {
    const llm = this.llm
    if (!llm) return this.send(conversationId, this.links.needsModel(this), { threadRootSeq })
    const streamId = randomId()
    const abort = new AbortController()
    this.streams.set(`${conversationId}:${streamId}`, abort)
    const typing = () => this.fire({ typing: { conversationId, kind: 'THINKING', threadRootSeq } })
    typing()
    const thinking = setInterval(typing, 3000)
    let text = '', buffered = '', started = false, failure = null
    const flush = () => { if (buffered) { this.fire({ streamDelta: { conversationId, streamId, text: buffered } }); buffered = '' } }
    const ticker = setInterval(flush, 150)
    try {
      for await (const token of complete(llm, messages, abort.signal)) {
        if (!started) { started = true; clearInterval(thinking); await this.request({ streamStart: { conversationId, streamId, threadRootSeq } }) }
        text += token; buffered += token
        if (buffered.length > 3000) flush()
      }
    } catch (e) {
      if (!abort.signal.aborted) failure = e
    } finally {
      clearInterval(thinking); clearInterval(ticker); this.streams.delete(`${conversationId}:${streamId}`)
    }
    const final = failure ? `⚠️ The model call failed: ${failure.message}`.slice(0, 500) : ((text.trim() || '(no answer)') + suffix).slice(0, 16_000)
    const send = { conversationId, clientMsgId: randomId(), plain: { message: { content: { text: final }, threadRootSeq } } }
    if (started) { flush(); await this.request({ streamEnd: { streamId, final: send } }) }
    else { this.fire({ typing: { conversationId, kind: 'STOPPED', threadRootSeq } }); await this.request({ send }) }
    return final
  }
}

/** Lines "Name: text" of the messages among [events], oldest first, for prompts. */
export async function transcript(bot, events) {
  const lines = []
  for (const e of events) {
    const text = e.plain?.message?.content?.text
    if (!text) continue
    lines.push(`${(await bot.user(e.senderId)).name}: ${text}`)
  }
  return lines.join('\n')
}

/** Text and mentions (UTF-8 byte ranges, timeline.proto Mention) from strings and { userId, name } parts. */
export function compose(parts) {
  if (!Array.isArray(parts)) return { text: String(parts) }
  let text = ''
  const mentions = []
  for (const part of parts) {
    if (typeof part === 'string') { text += part; continue }
    const label = `@${part.name}`
    mentions.push({ userId: part.userId, offset: Buffer.byteLength(text), length: Buffer.byteLength(label) })
    text += label
  }
  return { text, ...(mentions.length && { mentions }) }
}

export function randomId() { return crypto.getRandomValues(new BigUint64Array(1))[0].toString() }
