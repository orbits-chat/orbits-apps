// SPDX-License-Identifier: Apache-2.0
// Any OpenAI-compatible Chat Completions API (OpenAI, Anthropic, OpenRouter, Ollama, vLLM, ...), streamed.
import { config } from './config.mjs'

/** The installation's own model (bring your own key), else the deployment's default, else null. */
export function modelOf(settings) {
  const s = settings?.llm
  if (s?.model && s?.baseUrl) return { baseUrl: s.baseUrl.replace(/\/$/, ''), apiKey: s.apiKey ?? '', model: s.model }
  return config.llm
}

export async function* complete(llm, messages, signal) {
  const r = await fetch(`${llm.baseUrl}/chat/completions`, {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', ...(llm.apiKey && { authorization: `Bearer ${llm.apiKey}` }) },
    body: JSON.stringify({ model: llm.model, messages, stream: true }),
  })
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 200)}`)
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const chunk of r.body) {
    buffer += decoder.decode(chunk, { stream: true })
    let newline
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).trim()
      buffer = buffer.slice(newline + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      const token = JSON.parse(data).choices?.[0]?.delta?.content
      if (token) yield token
    }
  }
}

/** The whole answer at once, for short internal questions (search queries, moderation). */
export async function ask(llm, messages) {
  let text = ''
  for await (const token of complete(llm, messages, AbortSignal.timeout(60_000))) text += token
  return text.trim()
}
