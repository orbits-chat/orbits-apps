// Pure parts of the apps. End-to-end against a real orbits server: test/e2e.mjs (README.md).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verify, createPublicKey } from 'node:crypto'
process.env.DATA_DIR = `/tmp/orbits-apps-unit-${process.pid}`
process.env.ORBITS_SERVER_API = 'https://localhost=http://127.0.0.1:8080'
const { parse } = await import('../src/apps/poll.mjs')
const { parseWindow } = await import('../src/apps/summary.mjs')
const { parsePlan, localTime } = await import('../src/apps/checkin.mjs')
const { compose } = await import('../src/core/orbits.mjs')
const { COMMAND } = await import('../src/apps/kindness.mjs')
const { keywords } = await import('../src/apps/ask.mjs')
const { registrationKey, signRegistration, seal, open, signLink, readLink } = await import('../src/core/keys.mjs')

test('polls parse with bars, lines or a question and commas', () => {
  assert.deepEqual(parse('Lunch? | Kimbap | Pizza'), { question: 'Lunch?', options: ['Kimbap', 'Pizza'], anonymous: false })
  assert.deepEqual(parse('점심 뭐 먹지? 김밥, 피자, 국밥 익명').options, ['김밥', '피자', '국밥'])
  assert.equal(parse('점심 뭐 먹지? 김밥, 피자 익명').anonymous, true)
  assert.equal(parse('no options here'), null)
  assert.equal(parse('Q? | only one'), null)
})

test('summary windows', () => {
  assert.equal(parseWindow('').count, 100)
  assert.equal(parseWindow('300').count, 300)
  assert.equal(parseWindow('9999').count, 500)
  assert.ok(Math.abs(parseWindow('24h').since - (Date.now() - 86400_000)) < 1000)
  assert.ok(Math.abs(parseWindow('3일').since - (Date.now() - 3 * 86400_000)) < 1000)
})

test('check-in plans and local time', () => {
  assert.deepEqual(parsePlan(['9:05', 'Asia/Seoul', 'mon-fri']), { time: '09:05', minutes: 545, timeZone: 'Asia/Seoul', days: [1, 2, 3, 4, 5] })
  assert.deepEqual(parsePlan(['10:00', 'UTC', 'fri-mon']).days, [0, 1, 5, 6])
  assert.match(parsePlan(['10:00', 'Mars/Base']), /Unknown time zone/)
  assert.match(parsePlan(['25:00']), /time like/)
  const t = localTime(new Date('2026-12-14T23:30:00Z'), 'Asia/Seoul') // Tuesday 08:30 in Seoul
  assert.deepEqual(t, { date: '2026-12-15', weekday: 2, minutes: 510 })
})

test('commands end at Unicode word boundaries', () => {
  assert.ok(COMMAND.test('편지 @minji 고마워요'))
  assert.ok(COMMAND.test('kudos @minji'))
  assert.ok(!COMMAND.test('편지함 정리했어요'))
  assert.ok(!COMMAND.test('lettering is fun'))
})

test('search keywords drop question words', () => {
  assert.deepEqual(keywords('what did we decide about lunch?'), ['decide', 'lunch'])
  assert.deepEqual(keywords('점심 메뉴 결정'), ['점심', '메뉴', '결정'])
})

test('mentions are placed by UTF-8 byte offsets', () => {
  const c = compose(['🎉 Kudos to ', { userId: '7', name: 'Minji Kim' }, ' from ', { userId: '3', name: '앨리스' }])
  assert.equal(c.text, '🎉 Kudos to @Minji Kim from @앨리스')
  const bytes = Buffer.from(c.text)
  assert.deepEqual(c.mentions.map(m => bytes.subarray(m.offset, m.offset + m.length).toString()), ['@Minji Kim', '@앨리스'])
})

test('registration signatures verify with the manifest key; secrets and links round-trip', () => {
  const key = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(registrationKey, 'base64')]), format: 'der', type: 'spki' })
  const sig = signRegistration('https://apps.test/summary/manifest.json', 'https://chat.test', 123)
  assert.ok(verify(null, Buffer.from('orbits-app-registration\nhttps://apps.test/summary/manifest.json\nhttps://chat.test\n123'), key, Buffer.from(sig, 'base64')))
  assert.equal(open(seal('sk-secret 🔑')), 'sk-secret 🔑')
  const link = signLink({ s: 'x', exp: Date.now() + 1000 })
  assert.equal(readLink(link).s, 'x')
  assert.equal(readLink(link.slice(0, -2) + 'xx'), null)
  assert.equal(readLink(signLink({ exp: Date.now() - 1 })), null)
})

test('servers on a private address are refused unless ORBITS_SERVER_API routes them', async () => {
  const { checkServer } = await import('../src/core/net.mjs')
  assert.equal(await checkServer('https://localhost/'), 'https://localhost')
  await assert.rejects(checkServer('https://127.0.0.1'), /public addresses/)
})
