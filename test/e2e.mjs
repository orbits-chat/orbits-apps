// End to end against a fresh orbits server (its first account is created here). Run by test/e2e.sh.
// orbits at ORBITS (http://localhost:8080), these apps at APPS (http://localhost:3000), the fake model at localhost:4000.
const ORBITS = process.env.ORBITS ?? 'http://localhost:8080'
const APPS = process.env.APPS_URL ?? 'http://localhost:3000'
const ok = m => console.log('✅', m)
const fail = m => { console.log('❌', m); process.exit(1) }
const sleep = ms => new Promise(r => setTimeout(r, ms))
const rest = async (method, path, body, token) => {
  const r = await fetch(ORBITS + path, { method, headers: { 'content-type': 'application/json', accept: 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: body && JSON.stringify(body) })
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${path}: ${j.message ?? r.status}`); return j
}

class Client {
  constructor(name, auth) { Object.assign(this, { name, auth, frames: [], reqId: 0, waiting: new Map() }) }
  async connect() {
    this.ws = new WebSocket(ORBITS.replace(/^http/, 'ws') + '/v1/ws', 'orbits.v1.json')
    this.ws.onmessage = m => { const f = JSON.parse(m.data); if (f.reqId && this.waiting.has(f.reqId)) { this.waiting.get(f.reqId)(f); this.waiting.delete(f.reqId) } else this.frames.push(f) }
    await new Promise(r => this.ws.onopen = r)
    await this.req({ auth: { token: this.auth.token, protocolVersion: 1 } })
    return this
  }
  req(op) { const id = String(++this.reqId); this.ws.send(JSON.stringify({ reqId: id, ...op })); return new Promise(r => this.waiting.set(id, r)).then(f => { if (f.error) throw new Error(f.error.message); return f }) }
  async until(pick, what, ms = 10_000) {
    const end = Date.now() + ms
    while (Date.now() < end) { for (const [i, f] of this.frames.entries()) { const v = pick(f); if (v) { this.frames.splice(i, 1); return v } } await sleep(25) }
    const seen = this.frames.flatMap(f => f.events?.events ?? []).map(textOf).filter(Boolean).slice(-5)
    fail(`${this.name}: timed out waiting for ${what}; last messages: ${JSON.stringify(seen)}`)
  }
  /** The next stored message (or edit) from [userId] in [conv], optionally matching [pattern]. */
  message(userId, conv, pattern, what) {
    return this.until(f => f.events?.events?.find(e => e.senderId === userId && (!conv || e.conversationId === conv) && e.plain && (e.plain.message && !e.plain.message.streamId || e.plain.edit || e.plain.message?.streamId)
      && (!pattern || pattern.test(textOf(e)))), what ?? `a message matching ${pattern}`)
  }
  send(conv, text, extra = {}) {
    return this.req({ send: { conversationId: conv, clientMsgId: String(Math.floor(Math.random() * 1e15)), plain: { message: { content: { text, ...extra.content }, ...extra.message } } } }).then(f => f.sendResult.seq)
  }
  click(conv, targetSeq, actionId, value) {
    return this.req({ send: { conversationId: conv, clientMsgId: String(Math.floor(Math.random() * 1e15)), plain: { action: { targetSeq, actionId, value } } } })
  }
}
const textOf = e => e.plain?.message?.content?.text ?? e.plain?.edit?.content?.text ?? ''
const mention = (bot, label) => ({ content: { mentions: [{ userId: bot.id, offset: 0, length: Buffer.byteLength(label) }] } })

// ---- accounts, a workspace, the apps offered on the server and installed through the marketplace flow
const alice = await rest('POST', '/v1/auth/signup', { handle: 'alice', email: 'a@x.test', password: 'password123', displayName: 'Alice' })
const ws = await rest('POST', '/v1/workspaces', { name: 'Team' }, alice.token)
const invite = (await rest('POST', `/v1/workspaces/${ws.id}/invites`, {}, alice.token)).code
const minji = await rest('POST', '/v1/auth/signup', { handle: 'minji', email: 'm@x.test', password: 'password123', displayName: 'Minji', inviteCode: invite })
const carol = await rest('POST', '/v1/auth/signup', { handle: 'carol', email: 'c@x.test', password: 'password123', displayName: 'Carol', inviteCode: invite })
const apps = ['summary', 'checkin', 'kindness', 'ask', 'poll']
const bots = {}
let pollSettings
for (const app of apps) {
  await rest('POST', '/v1/admin/catalog', { manifestUrl: `${APPS}/${app}/manifest.json` }, alice.token) // offered on the server
  const start = await fetch(`${APPS}/${app}/install?server=${encodeURIComponent(ORBITS)}&workspace_id=${ws.id}`, { redirect: 'manual' })
  if (start.status !== 302) fail(`${app} install: ${start.status} ${await start.text()}`)
  const q = new URL(start.headers.get('location')).searchParams // the app registered itself and sent us to the consent screen
  const approved = await rest('POST', '/v1/oauth/authorize', { clientId: q.get('client_id'), redirectUri: q.get('redirect_uri'), workspaceId: ws.id,
    state: q.get('state'), codeChallenge: q.get('code_challenge'), codeChallengeMethod: q.get('code_challenge_method') }, alice.token)
  const page = await (await fetch(approved.redirectUrl)).text()
  if (!page.includes('is installed')) fail(`${app} callback: ${page.slice(0, 300)}`)
  if (!/href="([^"]*\/settings\?t=[^"]+)"/.test(page)) fail(`${app}: settings missing from install confirmation`)
  // Open settings from the workspace catalog, without reinstalling.
  const catalog = await rest('GET', `/v1/workspaces/${ws.id}/catalog`, null, alice.token)
  const entry = catalog.entries.find(e => e.manifest?.id === `me.startupme.${app}`)
  if (!entry?.installed || !entry.settingsAvailable) fail(`${app}: settings missing from installed catalog`)
  const { url } = await rest('POST', `/v1/workspaces/${ws.id}/apps/${entry.app.id}/settings`, {}, alice.token)
  const handoff = await fetch(url, { redirect: 'manual' })
  if (handoff.status !== 303) fail(`${app} settings handoff: ${handoff.status}`)
  if ((await fetch(url, { redirect: 'manual' })).status !== 400) fail(`${app}: reused settings handoff`)
  const settings = handoff.headers.get('location')
  if (app === 'poll') {
    pollSettings = settings
    if (!(await (await fetch(settings)).text()).includes('name="anonymousByDefault"')) fail('Poll: missing anonymity option')
  } else {
    const r = await fetch(settings, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ llm_base_url: 'http://localhost:4000/v1', llm_model: 'fake-1', llm_api_key: 'test-key', aiSummary: 'on', moderate: 'on' }) })
    if (r.status !== 303) fail(`${app} settings: ${r.status}`)
  }
}
for (const b of (await rest('GET', `/v1/workspaces/${ws.id}/bots`, null, alice.token)).bots) bots[b.user.displayName] = b.user
if (Object.keys(bots).length !== 5) fail('bots: ' + JSON.stringify(Object.keys(bots)))
ok(`5 apps offered, self-registered (signed), installed through OAuth+PKCE, models set per workspace: ${Object.keys(bots).join(', ')}`)
await sleep(1000)

const [a, m, c] = await Promise.all([new Client('alice', alice).connect(), new Client('minji', minji).connect(), new Client('carol', carol).connect()])
const general = (await a.req({ createConversation: { workspaceId: ws.id, kind: 'CHANNEL', name: 'general', memberIds: [minji.user.id, carol.user.id, ...Object.values(bots).map(b => b.id)] } })).conversations.conversations[0].id
await sleep(300)

// ---- Poll
const p = await a.send(general, '@Poll Lunch? | Kimbap | Pizza', mention(bots.Poll, '@Poll'))
const posted = await m.message(bots.Poll.id, general, /Lunch\?/)
await m.click(general, posted.seq, 'vote:0', '0')
await m.message(bots.Poll.id, general, /Kimbap: 1 \(Minji\)/, 'the poll updated with minji\'s vote')
await c.click(general, posted.seq, 'vote:0', '0')
await a.message(bots.Poll.id, general, /Kimbap: 2 \(Minji, Carol\)[\s\S]*2 votes/, 'two votes')
await a.click(general, posted.seq, 'close', 'close')
const closed = await a.message(bots.Poll.id, general, /closed/, 'the poll closed')
if (closed.plain.edit.content.blocks?.length) fail('closed poll still has buttons')
ok('Poll: buttons vote, the message updates live with names, the author closes it (buttons gone)')
const pollSave = await fetch(pollSettings, { method: 'POST', redirect: 'manual',
  body: new URLSearchParams({ anonymousByDefault: 'on' }) })
if (pollSave.status !== 303) fail(`Poll settings: ${pollSave.status}`)
await a.send(general, '@Poll Review time? | Today | Tomorrow', mention(bots.Poll, '@Poll'))
const anonymous = await m.message(bots.Poll.id, general, /Review time\?/)
await m.click(general, anonymous.seq, 'vote:0', '0')
const anonymousVote = await a.message(bots.Poll.id, general, /Today: 1\b/)
if (!textOf(anonymousVote).includes('anonymous') || textOf(anonymousVote).includes('Minji')) fail('Poll: default did not hide the voter name')
ok('Poll: saving the workspace default hides voter names in new polls')

// ---- Summary (a few messages to summarize first)
await m.send(general, 'Shall we pick kimbap for the team lunch on Friday?')
await c.send(general, 'Yes, kimbap. I will book the place by Thursday.')
await a.send(general, '@Summary', mention(bots.Summary, '@Summary'))
const summary = await a.message(bots.Summary.id, general, /FAKE-SUMMARY/, 'the summary')
if (!/of [4-9] lines|of \d\d lines/.test(textOf(summary)) || summary.plain.message.threadRootSeq === '0') fail('summary: ' + JSON.stringify(summary.plain.message))
ok(`Summary: streamed into a thread on the request, from the channel transcript: "${textOf(summary)}"`)

// ---- Ask
const dmAsk = (await m.req({ createConversation: { workspaceId: ws.id, kind: 'DM', memberIds: [bots.Ask.id] } })).conversations.conversations[0].id
await m.send(dmAsk, 'what did we decide about lunch?')
const answer = await m.message(bots.Ask.id, dmAsk, /kimbap/, 'an answer')
if (!/\[1\] #general/.test(textOf(answer))) fail('ask sources: ' + textOf(answer))
ok(`Ask: searched, answered with sources: ${JSON.stringify(textOf(answer).split('\n').slice(0, 3))}`)

// ---- Kindness: an anonymous letter, its reply and report; kudos and the ranking
const dmKind = (await m.req({ createConversation: { workspaceId: ws.id, kind: 'DM', memberIds: [bots.Kindness.id] } })).conversations.conversations[0].id
await m.send(dmKind, '편지 @carol 발표 정말 멋졌어요')
const letter = await c.message(bots.Kindness.id, null, /anonymous colleague[\s\S]*발표 정말 멋졌어요/, 'the letter')
if (/minji/i.test(textOf(letter)) || letter.plain.message.content.blocks.length !== 2) fail('letter: ' + JSON.stringify(letter.plain.message))
await m.message(bots.Kindness.id, dmKind, /Delivered anonymously/)
await c.click(letter.conversationId, letter.seq, 'reply', letter.plain.message.content.blocks[0].button.value)
await c.message(bots.Kindness.id, letter.conversationId, /Write your reply/)
await c.send(letter.conversationId, '고마워요!')
await m.message(bots.Kindness.id, dmKind, /Carol replied to your letter[\s\S]*고마워요/, 'the reply, from Carol by name')
await c.click(letter.conversationId, letter.seq, 'report', letter.plain.message.content.blocks[1].button.value)
const report = await a.message(bots.Kindness.id, null, /reported an anonymous letter/, 'the report to the admin')
if (/minji/i.test(textOf(report))) fail('the report revealed the writer')
await m.send(dmKind, 'letter @carol you idiot')
await m.message(bots.Kindness.id, dmKind, /not delivered/, 'the moderation refusal')
ok('Kindness: anonymous letter (writer hidden), named reply back, report to admins without the writer, moderation blocks an insult')
await m.send(general, '@Kindness kudos @carol great demo!', mention(bots.Kindness, '@Kindness'))
const card = await c.message(bots.Kindness.id, null, /Kudos to @Carol from @Minji/, 'the kudos card')
if ((await a.req({ listChannels: { workspaceId: ws.id, query: 'kudos' } })).conversations.conversations[0]?.id !== card.conversationId) fail('card not in #kudos')
await m.send(dmKind, 'kudos top')
await m.message(bots.Kindness.id, dmKind, /1\. Carol: 1/, 'the ranking')
ok('Kindness: kudos card in #kudos (created by the app) with mentions, and the monthly ranking')

// ---- Check-in
await a.send(general, '@Check-in setup 09:30 Asia/Seoul mon-sun', mention(bots['Check-in'], '@Check-in'))
await a.message(bots['Check-in'].id, general, /Check-in set: 09:30 Asia\/Seoul/)
await a.send(general, '@Check-in now', mention(bots['Check-in'], '@Check-in'))
for (const [client, name] of [[a, 'Alice'], [m, 'Minji'], [c, 'Carol']]) {
  const q1 = await client.message(bots['Check-in'].id, null, /1\. What did you get done/, `${name}'s first question`)
  await client.send(q1.conversationId, `${name} shipped X`)
  await client.message(bots['Check-in'].id, q1.conversationId, /2\. /)
  await client.send(q1.conversationId, `${name} works on Y`)
  await client.message(bots['Check-in'].id, q1.conversationId, /3\. /)
  await client.send(q1.conversationId, name === 'Carol' ? 'waiting for the API keys' : 'nothing')
  await client.message(bots['Check-in'].id, q1.conversationId, /Thanks!/)
}
const post = await m.message(bots['Check-in'].id, general, /Check-in \d{4}-\d\d-\d\d[\s\S]*\*\*Carol\*\*[\s\S]*waiting for the API keys/, 'the check-in post')
await m.until(f => f.events?.events?.find(e => e.senderId === bots['Check-in'].id && e.plain?.message?.threadRootSeq === post.seq && /FAKE-CHECKIN-SUMMARY/.test(textOf(e))), 'the AI summary in its thread')
ok('Check-in: DMs everyone the questions, collects the answers, posts them to the channel when all answered, with an AI summary thread')

// ---- Check-in on schedule: set for the current minute (UTC), the scheduler starts it
const ops = (await a.req({ createConversation: { workspaceId: ws.id, kind: 'CHANNEL', name: 'ops', memberIds: [minji.user.id, bots['Check-in'].id] } })).conversations.conversations[0].id
const hhmm = new Date().toISOString().slice(11, 16)
await a.send(ops, `@Check-in setup ${hhmm} UTC mon-sun`, mention(bots['Check-in'], '@Check-in'))
await a.message(bots['Check-in'].id, ops, /Check-in set/)
await m.message(bots['Check-in'].id, null, /Check-in for #ops[\s\S]*1\. What did you get done/, 'the scheduled check-in question')
ok(`Check-in: the scheduler started the #ops check-in at ${hhmm} UTC by itself`)
process.exit(0)
