// SPDX-License-Identifier: Apache-2.0
// Check-in: a daily stand-up for a channel. "@Check-in setup 09:30 Asia/Seoul mon-fri" (a workspace admin, in the
// channel). At that time every member gets the questions in a DM; their answers go back to the channel as one post
// when everyone answered or the window (2 hours) ends, with an optional summary of themes and blockers.
const QUESTIONS = ['What did you get done since the last check-in?', 'What are you working on today?', 'Is anything blocking you?']
const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }
const WINDOW_MINUTES = 120
const SUMMARY = `These are a team's stand-up answers. In the language most answers use, write two short sections, leaving out an
empty one: **Themes** (what the team is focused on) and **Blockers** (who is blocked by what, and who might help). Be brief.`

export default {
  id: 'checkin', name: 'Check-in', emoji: '☀️', usesModel: true, categories: ['productivity', 'team'],
  description: 'Daily stand-ups by DM: asks each member, then posts everyone\'s answers to the channel.',
  help: `<p>In a channel, a workspace admin mentions it: <code>@Check-in setup 09:30 Asia/Seoul mon-fri</code>. Then
    <code>@Check-in now</code> starts one at once, <code>@Check-in status</code> shows the plan and today's answers, and
    <code>@Check-in off</code> stops it. Members answer in their DM with Check-in.</p>`,
  settingsFields: [{ key: 'aiSummary', label: 'Add a summary of themes and blockers (uses the language model)', type: 'checkbox', default: true }],

  async onMessage(bot, ev, said) {
    if (said.dm) return answer(bot, ev, said.text)
    if (!said.mentioned) return
    const conv = ev.conversationId
    const where = { threadRootSeq: said.threadRoot !== '0' ? said.threadRoot : ev.seq }
    const [command, ...args] = said.text.split(/\s+/)
    const plans = bot.state.get('plans') ?? {}
    switch ((command ?? '').toLowerCase()) {
      case 'setup': {
        if (!(await bot.isAdmin(ev.senderId))) return bot.send(conv, 'Only workspace admins can set up check-ins.', where)
        const plan = parsePlan(args)
        if (typeof plan === 'string') return bot.send(conv, plan, where)
        plans[conv] = plan
        bot.state.set('plans', plans)
        return bot.send(conv, `☀️ Check-in set: ${plan.time} ${plan.timeZone} on ${describeDays(plan.days)}. Members get the questions by DM and have ${WINDOW_MINUTES / 60} hours to answer.`, where)
      }
      case 'now':
        if (!plans[conv]) return bot.send(conv, 'Set it up first: @Check-in setup 09:30 Asia/Seoul mon-fri', where)
        await start(bot, conv, plans[conv])
        return bot.send(conv, 'Check-in started: I asked everyone by DM.', where)
      case 'off':
      case 'stop':
        if (!(await bot.isAdmin(ev.senderId))) return bot.send(conv, 'Only workspace admins can stop check-ins.', where)
        delete plans[conv]
        bot.state.set('plans', plans)
        return bot.send(conv, 'Check-ins for this channel are off.', where)
      case 'status': {
        const plan = plans[conv]
        const run = bot.state.get(`run:${conv}`)
        const progress = run && !run.done ? ` Today: ${Object.keys(run.answers).filter(u => run.answers[u].length === QUESTIONS.length).length} of ${run.members.length} answered.` : ''
        return bot.send(conv, plan ? `☀️ ${plan.time} ${plan.timeZone} on ${describeDays(plan.days)}.${progress}` : 'No check-in here. A workspace admin can set one up: @Check-in setup 09:30 Asia/Seoul mon-fri', where)
      }
      default:
        return bot.send(conv, 'Commands: setup 09:30 Asia/Seoul mon-fri · now · status · off', where)
    }
  },

  async onTick(bot, now) {
    const plans = bot.state.get('plans') ?? {}
    for (const [conv, plan] of Object.entries(plans)) {
      const local = localTime(now, plan.timeZone)
      const run = bot.state.get(`run:${conv}`)
      if (run && !run.done) {
        if (now.getTime() >= run.endsAt) await finish(bot, conv, run)
        else if (!run.reminded && now.getTime() >= run.endsAt - 30 * 60_000) await remind(bot, conv, run)
        continue
      }
      const due = plan.days.includes(local.weekday) && local.minutes >= plan.minutes && local.minutes < plan.minutes + WINDOW_MINUTES
      if (due && run?.date !== local.date) await start(bot, conv, plan)
    }
  },
}

export function parsePlan(args) {
  const [time, timeZone = 'UTC', days = 'mon-fri'] = args
  const t = /^(\d{1,2}):(\d{2})$/.exec(time ?? '')
  if (!t || Number(t[1]) > 23 || Number(t[2]) > 59) return 'Give a time like 09:30: @Check-in setup 09:30 Asia/Seoul mon-fri'
  try { new Intl.DateTimeFormat('en-US', { timeZone }) } catch { return `Unknown time zone "${timeZone}". Use an IANA name such as Asia/Seoul or Europe/Berlin.` }
  const list = parseDays(days)
  if (!list) return 'Give days like mon-fri, or mon,wed,fri.'
  return { time: `${t[1].padStart(2, '0')}:${t[2]}`, minutes: Number(t[1]) * 60 + Number(t[2]), timeZone, days: list }
}

function parseDays(text) {
  const out = new Set()
  for (const part of text.toLowerCase().split(',')) {
    const [a, b] = part.split('-').map(d => DAYS[d.trim().slice(0, 3)])
    if (a === undefined || (part.includes('-') && b === undefined)) return null
    if (b === undefined) out.add(a)
    else for (let d = a; ; d = (d + 1) % 7) { out.add(d); if (d === b) break }
  }
  return [...out].sort()
}

const describeDays = days => days.map(d => Object.keys(DAYS)[d]).join(', ')

/** The date, weekday and minutes after midnight in [timeZone]. */
export function localTime(date, timeZone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', weekday: 'short', year: 'numeric',
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(date).map(p => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, weekday: DAYS[parts.weekday.toLowerCase()], minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

async function start(bot, conv, plan) {
  const members = []
  for (const id of await bot.members(conv)) if (id !== bot.botId && !(await bot.user(id)).isBot) members.push(id)
  const now = Date.now()
  const run = { date: localTime(new Date(now), plan.timeZone).date, startedAt: now, endsAt: now + WINDOW_MINUTES * 60_000, members, answers: {}, reminded: false }
  bot.state.set(`run:${conv}`, run)
  const channel = (await bot.conversation(conv))?.name ?? 'your team'
  for (const id of members) {
    const dm = await bot.dmWith(id)
    bot.state.set(`asking:${id}`, conv)
    await bot.send(dm, `☀️ Check-in for #${channel} (${run.date}). ${QUESTIONS.length} questions; reply here.\n\n1. ${QUESTIONS[0]}`)
  }
}

/** A DM from a member: the answer to the question they were asked last. */
async function answer(bot, ev, text) {
  const conv = bot.state.get(`asking:${ev.senderId}`)
  const run = conv && bot.state.get(`run:${conv}`)
  if (!run || run.done || !run.members.includes(ev.senderId)) {
    return bot.send(ev.conversationId, 'No check-in is waiting for you right now. I will message you when the next one starts.')
  }
  const mine = run.answers[ev.senderId] ??= []
  if (mine.length >= QUESTIONS.length) return bot.send(ev.conversationId, 'You already answered today. Thanks!')
  mine.push(text)
  bot.state.set(`run:${conv}`, run)
  if (mine.length < QUESTIONS.length) return bot.send(ev.conversationId, `${mine.length + 1}. ${QUESTIONS[mine.length]}`)
  bot.state.set(`asking:${ev.senderId}`, null)
  await bot.send(ev.conversationId, 'Thanks! Your answers go to the channel when everyone has answered or the window ends.')
  if (run.members.every(u => run.answers[u]?.length === QUESTIONS.length)) await finish(bot, conv, run)
}

async function remind(bot, conv, run) {
  run.reminded = true
  bot.state.set(`run:${conv}`, run)
  for (const id of run.members) {
    if ((run.answers[id]?.length ?? 0) < QUESTIONS.length) await bot.dm(id, '⏰ 30 minutes left to answer today\'s check-in.')
  }
}

async function finish(bot, conv, run) {
  run.done = true
  bot.state.set(`run:${conv}`, run)
  const lines = [`📝 **Check-in ${run.date}**`]
  const missing = []
  for (const id of run.members) {
    const a = run.answers[id] ?? []
    if (!a.length) { missing.push((await bot.user(id)).name); continue }
    lines.push('', `**${(await bot.user(id)).name}**`, ...a.map((text, i) => `• ${QUESTIONS[i]} ${text}`))
  }
  if (missing.length) lines.push('', `No answer: ${missing.join(', ')}`)
  const seq = await bot.send(conv, lines.join('\n'))
  const answered = run.members.filter(u => run.answers[u]?.length)
  if ((bot.settings.aiSummary ?? true) && bot.llm && answered.length) {
    await bot.answer(conv, seq, [{ role: 'system', content: SUMMARY }, { role: 'user', content: lines.join('\n') }])
  }
  for (const id of run.members) if (bot.state.get(`asking:${id}`) === conv) bot.state.set(`asking:${id}`, null)
}

