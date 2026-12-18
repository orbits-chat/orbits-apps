// SPDX-License-Identifier: Apache-2.0
// The server URL in an install link comes from whoever opened it: never let it point us at our own network.
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { config } from './config.mjs'

function isPrivate(address) {
  if (address.includes(':')) {
    const a = address.toLowerCase()
    return a === '::1' || a === '::' || a.startsWith('fc') || a.startsWith('fd') || a.startsWith('fe80') || (a.startsWith('::ffff:') && isPrivate(a.slice(7)))
  }
  const [x, y] = address.split('.').map(Number)
  return x === 10 || x === 127 || x === 0 || (x === 169 && y === 254) || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 100 && y >= 64 && y <= 127) || x >= 224
}

/** An orbits server URL we may talk to, normalized (no trailing slash), or an Error. */
export async function checkServer(raw) {
  let url
  try { url = new URL(raw) } catch { throw new Error('not a URL') }
  const server = url.origin + url.pathname.replace(/\/$/, '')
  if (config.servers.length && !config.servers.includes(server)) throw new Error('this deployment serves only its own orbits servers')
  if (config.allowPrivate) return server
  if (url.protocol !== 'https:') throw new Error('orbits servers must use https')
  if (config.serverApi[server]) return server // ORBITS_SERVER_API: the operator routes this server, so its public name may resolve privately (split DNS)
  const host = url.hostname
  // shortcut: resolved once here; a server that rebinds its DNS later could still be reached privately; pin the address if this becomes a target.
  const addresses = isIP(host) ? [host] : (await lookup(host, { all: true })).map(a => a.address)
  if (!addresses.length || addresses.some(isPrivate)) throw new Error('orbits servers must be on public addresses')
  return server
}
