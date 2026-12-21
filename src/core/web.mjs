// SPDX-License-Identifier: Apache-2.0
// The HTTP side: manifests, installing on any orbits server (self-registration, then OAuth with PKCE), settings
// pages (bring your own model), and the landing page. docs/marketplace.md in the orbits server repository.
import { createServer } from 'node:http'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { apiOf, config } from './config.mjs'
import { installations, registration, registrations } from './store.mjs'
import { readLink, registrationKey, signLink, signRegistration } from './keys.mjs'
import { checkServer } from './net.mjs'

const escape = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const page = (title, body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)}</title><body style="font:16px/1.5 system-ui,sans-serif;max-width:640px;margin:60px auto;padding:0 16px;color:#1d1c1d">${body}</body></html>`
const button = (href, label) => `<a href="${escape(href)}" style="display:inline-block;background:#1264a3;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none">${escape(label)}</a>`

const hasSettings = app => Boolean(app.usesModel || app.settingsFields?.length)

export function manifestOf(app) {
  const base = `${config.publicUrl}/${app.id}`
  return {
    manifest_version: 1, id: `me.startupme.${app.id}`, name: app.name, description: app.description,
    icon_url: `${base}/icon.svg`, publisher: { name: 'Startup Meme Lab', url: 'https://startupme.me' },
    homepage_url: base, install_url: `${base}/install`, redirect_uris: [`${base}/callback`],
    ...(hasSettings(app) && { settings_url: `${base}/settings` }),
    scopes: app.scopes ?? ['channels:create'], categories: app.categories ?? [], version: '0.1.0', registration_key: registrationKey,
  }
}

/** Our client credentials on [server], registering this app there first if needed (app.proto RegisterApp). */
async function credentials(app, server, { renew = false } = {}) {
  const known = registration(app.id, server)
  if (known && !renew) return known
  const manifestUrl = `${config.publicUrl}/${app.id}/manifest.json`
  const timestamp = Date.now()
  const r = await fetch(`${apiOf(server)}/oauth/register`, {
    method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ manifestUrl, timestamp: String(timestamp), signature: signRegistration(manifestUrl, server, timestamp) }),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j.message ?? `the server answered ${r.status}`)
  registrations.put(app.id, server, j.clientId, j.clientSecret)
  return { clientId: j.clientId, clientSecret: j.clientSecret }
}

export function links(app) {
  return {
    /** A signed link to this installation's settings, for one admin, valid a week. */
    settingsUrl: (bot, userId) => `${config.publicUrl}/${app.id}/settings?t=${signLink({ s: bot.installation.server, w: bot.workspaceId, u: userId, exp: Date.now() + 7 * 86400_000 })}`,
    needsModel: bot => `⚙️ ${app.name} needs a language model. A workspace admin can set one up: mention me with "settings" and I will send the link.`,
  }
}

export function startWeb(apps, { onInstalled }) {
  const pending = new Map() // state -> { app, server, verifier, workspace }
  const base = new URL(config.publicUrl).pathname.replace(/\/$/, '') // e.g. "/apps" behind a proxy on the orbits domain
  createServer(async (req, res) => {
    const url = new URL(req.url, config.publicUrl)
    if (base && url.pathname.startsWith(base)) url.pathname = url.pathname.slice(base.length) || '/'
    const send = (status, body, type = 'text/html; charset=utf-8', headers = {}) => {
      res.writeHead(status, { 'content-type': type, 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', ...headers }); res.end(body)
    }
    try {
      if (url.pathname === '/' || url.pathname === '') {
        return send(200, page('orbits apps', `<h1>orbits apps</h1><p>Apps for <a href="https://github.com/orbits-chat/orbits">orbits</a>,
          installable on any orbits server from its admin console (Apps › App catalog).</p><ul>${apps.map(a =>
          `<li><a href="${config.publicUrl}/${a.id}">${escape(a.name)}</a>: ${escape(a.description)}</li>`).join('')}</ul>`))
      }
      if (url.pathname === '/health') return send(200, 'ok', 'text/plain')
      if (url.pathname === '/catalog.json' && config.catalogFile && existsSync(config.catalogFile)) {
        return send(200, readFileSync(config.catalogFile), 'application/json', { 'cache-control': 'public, max-age=300' })
      }
      const [, id, action = ''] = url.pathname.split('/')
      const app = apps.find(a => a.id === id)
      if (!app) return send(404, page('Not found', '<h1>Not found</h1>'))

      if (action === '' ) return send(200, page(app.name, `<h1>${escape(app.name)}</h1><p>${escape(app.description)}</p>${app.help ?? ''}
        <p style="color:#666">Install it from your orbits server's admin console: open a workspace, Apps, App catalog.</p>`))
      if (action === 'manifest.json') return send(200, JSON.stringify(manifestOf(app), null, 2), 'application/json', { 'cache-control': 'public, max-age=300' })
      if (action === 'icon.svg') return send(200, icon(app), 'image/svg+xml')

      if (action === 'install') {
        const server = await checkServer(url.searchParams.get('server') ?? '').catch(e => { throw new UserError(`Cannot install on that server: ${e.message}`) })
        const creds = await credentials(app, server).catch(e => { throw new UserError(`The orbits server did not accept ${app.name}: ${e.message}`) })
        const state = randomBytes(16).toString('base64url')
        const verifier = randomBytes(32).toString('base64url')
        pending.set(state, { app: app.id, server, verifier })
        setTimeout(() => pending.delete(state), 10 * 60_000)
        const authorize = new URL(`${server}/oauth/authorize`)
        authorize.search = new URLSearchParams({
          client_id: creds.clientId, redirect_uri: `${config.publicUrl}/${app.id}/callback`, state,
          code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
          ...(url.searchParams.get('workspace_id') && { workspace_id: url.searchParams.get('workspace_id') }),
        })
        return send(302, '', 'text/plain', { location: authorize.toString() })
      }

      if (action === 'callback') {
        const flow = pending.get(url.searchParams.get('state'))
        pending.delete(url.searchParams.get('state'))
        if (!flow || flow.app !== app.id) return send(400, page('Expired', '<h1>This install attempt expired</h1><p>Start again from the admin console.</p>'))
        if (url.searchParams.get('error')) return send(200, page('Not installed', '<h1>Not installed</h1><p>The install was declined.</p>'))
        const exchange = async creds => fetch(`${apiOf(flow.server)}/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ grant_type: 'authorization_code', code: url.searchParams.get('code'), redirect_uri: `${config.publicUrl}/${app.id}/callback`,
            client_id: creds.clientId, client_secret: creds.clientSecret, code_verifier: flow.verifier }) })
        const r = await exchange(registration(app.id, flow.server))
        const token = await r.json()
        if (!r.ok) throw new UserError(`Install failed: ${token.error_description ?? token.error}`)
        const installation = { app: app.id, server: flow.server, workspace: String(token.workspace_id), botUser: String(token.bot_user_id),
          token: token.access_token, installer: String(token.installer_user_id), settings: installations.get(app.id, flow.server, String(token.workspace_id))?.settings ?? {} }
        installations.put(installation)
        const bot = onInstalled(app, installation)
        const settingsUrl = hasSettings(app) ? links(app).settingsUrl(bot, installation.installer) : null
        return send(200, page(`${app.name} installed`, `<h1>${escape(app.name)} is installed ✅</h1>${app.help ?? ''}
          ${settingsUrl ? `<p>${button(settingsUrl, 'Open settings')}</p><p style="color:#666">You can get this link again later: mention ${escape(app.name)} with "settings".</p>` : ''}`))
      }

      if (action === 'settings') {
        if (req.method === 'GET' && url.searchParams.has('settings_code')) {
          const server = (url.searchParams.get('server') ?? '').replace(/\/$/, '')
          const workspace = url.searchParams.get('workspace_id')
          const inst = hasSettings(app) && installations.get(app.id, server, workspace)
          if (!inst) throw new UserError('This app has no settings for the selected workspace.')
          await checkServer(inst.server)
          const r = await fetch(`${apiOf(inst.server)}/v1/apps/settings/redeem`, {
            method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000),
            headers: { authorization: `Bearer ${inst.token}`, 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ code: url.searchParams.get('settings_code') }),
          })
          const grant = await r.json()
          if (!r.ok || grant.workspaceId !== inst.workspace || !grant.userId) throw new UserError('This settings link is no longer valid. Open it again from the orbits admin console.')
          const t = signLink({ a: app.id, s: inst.server, w: inst.workspace, u: grant.userId, exp: Date.now() + 15 * 60_000 })
          return send(303, '', 'text/plain', { location: `${config.publicUrl}/${app.id}/settings?t=${encodeURIComponent(t)}`, 'cache-control': 'no-store' })
        }
        const link = readLink(url.searchParams.get('t'))
        const inst = link && (!link.a || link.a === app.id) && installations.get(app.id, link.s, link.w)
        if (!inst) return send(403, page('Link expired', '<h1>This settings link expired</h1><p>Mention the app with "settings" to get a new one.</p>'))
        if (req.method === 'POST') {
          const form = new URLSearchParams(await body(req))
          const settings = { ...inst.settings }
          if (app.usesModel) {
            settings.llm = { baseUrl: form.get('llm_base_url')?.trim() ?? '', model: form.get('llm_model')?.trim() ?? '',
              apiKey: form.get('llm_api_key') ? form.get('llm_api_key').trim() : (settings.llm?.apiKey ?? '') } // empty field keeps the stored key
          }
          for (const f of app.settingsFields ?? []) settings[f.key] = f.type === 'checkbox' ? form.get(f.key) === 'on' : (form.get(f.key) ?? '').trim()
          installations.settings(inst, settings)
          onInstalled(app, { ...inst, settings }, { reconnect: false })
          return send(303, '', 'text/plain', { location: `${config.publicUrl}/${app.id}/settings?saved=1&t=${encodeURIComponent(url.searchParams.get('t'))}` })
        }
        return send(200, page(`${app.name} settings`, settingsForm(app, inst, url.searchParams.get('saved'))))
      }
      send(404, page('Not found', '<h1>Not found</h1>'))
    } catch (e) {
      if (e instanceof UserError) return send(400, page('Problem', `<h1>Cannot continue</h1><p>${escape(e.message)}</p>`))
      console.error(e)
      send(500, page('Error', '<h1>Something went wrong</h1>'))
    }
  }).listen(config.port, () => console.log(`orbits apps (${apps.map(a => a.id).join(', ')}) on ${config.publicUrl}`))
}

class UserError extends Error {}

function body(req) {
  return new Promise((resolve, reject) => {
    let data = ''
    req.on('data', c => { data += c; if (data.length > 64 * 1024) req.destroy() })
    req.on('end', () => resolve(data)); req.on('error', reject)
  })
}

function settingsForm(app, inst, saved) {
  const s = inst.settings
  const input = (name, label, value, extra = '') => `<label style="display:block;margin:12px 0 4px">${escape(label)}</label>
    <input name="${name}" value="${escape(value)}" ${extra} style="width:100%;padding:8px;font:inherit;box-sizing:border-box">`
  const model = app.usesModel ? `<h2>Language model</h2><p style="color:#666">Any OpenAI-compatible Chat Completions API: OpenAI
    (https://api.openai.com/v1), Anthropic (https://api.anthropic.com/v1), OpenRouter, a local Ollama or vLLM. Your key is stored encrypted
    and only used for this workspace.</p>
    ${input('llm_base_url', 'Base URL', s.llm?.baseUrl ?? '', 'placeholder="https://api.openai.com/v1"')}
    ${input('llm_model', 'Model', s.llm?.model ?? '', 'placeholder="a model id from the provider"')}
    ${input('llm_api_key', s.llm?.apiKey ? 'API key (stored; leave empty to keep it)' : 'API key', '', 'type="password" autocomplete="off"')}` : ''
  const fields = (app.settingsFields ?? []).map(f => f.type === 'checkbox'
    ? `<label style="display:block;margin:12px 0"><input type="checkbox" name="${f.key}" ${s[f.key] ?? f.default ? 'checked' : ''}> ${escape(f.label)}</label>`
    : input(f.key, f.label, s[f.key] ?? f.default ?? '', f.placeholder ? `placeholder="${escape(f.placeholder)}"` : '')).join('')
  return `<h1>${escape(app.name)} settings</h1>${saved ? '<p style="color:#136b45">Saved ✓</p>' : ''}
    <form method="post">${model}${fields ? `<h2>Options</h2>${fields}` : ''}<p><button style="background:#1264a3;color:#fff;border:0;padding:10px 16px;border-radius:6px;font:inherit">Save</button></p></form>`
}

function icon(app) {
  const hue = [...app.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="hsl(${hue} 60% 45%)"/>
    <text x="32" y="42" font-size="30" text-anchor="middle" fill="#fff" font-family="system-ui">${escape(app.emoji ?? app.name[0])}</text></svg>`
}
