// An OpenAI-compatible Chat Completions server for tests: answers by the kind of system prompt, streamed.
import { createServer } from 'node:http'
createServer((req, res) => {
  let body = ''
  req.on('data', c => body += c)
  req.on('end', async () => {
    if (req.headers.authorization !== 'Bearer test-key') { res.writeHead(401); return res.end('{"error":"bad key"}') }
    const { messages } = JSON.parse(body)
    const system = messages[0].content, user = messages.at(-1).content
    const reply = system.includes('search queries') ? 'lunch decision'
      : system.includes('check a short message') ? (/idiot/i.test(user) ? 'block' : 'ok')
      : system.includes('stand-up answers') ? '**Themes** FAKE-CHECKIN-SUMMARY'
      : system.includes('summarize a team conversation') ? `**Summary** FAKE-SUMMARY of ${user.split('\n').filter(l => l.includes(': ')).length} lines`
      : system.includes('numbered chat messages') ? 'We chose kimbap [1].'
      : 'FAKE'
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const word of reply.split(/(?<= )/)) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: word } }] })}\n\n`)
      await new Promise(r => setTimeout(r, 5))
    }
    res.end('data: [DONE]\n\n')
  })
}).listen(Number(process.env.FAKE_LLM_PORT ?? 4000))
