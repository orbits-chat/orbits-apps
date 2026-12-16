// SPDX-License-Identifier: Apache-2.0
// Two keys, created on first start in DATA_DIR and kept there: the Ed25519 key that signs our registrations on orbits
// servers (its public half is in every manifest), and the AES key that seals tokens, secrets and settings at rest.
import { createCipheriv, createDecipheriv, createHmac, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { config } from './config.mjs'

mkdirSync(config.dataDir, { recursive: true, mode: 0o700 })
const file = name => `${config.dataDir}/${name}`

function keep(name, make) {
  if (!existsSync(file(name))) writeFileSync(file(name), make(), { mode: 0o600 })
  return readFileSync(file(name), 'utf8')
}

const signingPem = process.env.SIGNING_KEY || keep('signing.pem', () => generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }))
const signingKey = createPrivateKey(signingPem)
const secret = Buffer.from(process.env.SECRET_KEY || keep('secret.key', () => randomBytes(32).toString('base64')), 'base64')
if (secret.length !== 32) throw new Error('SECRET_KEY must be 32 bytes, base64')

/** base64 raw Ed25519 public key, for manifests' registration_key. */
export const registrationKey = createPublicKey(signingKey).export({ type: 'spki', format: 'der' }).subarray(-32).toString('base64')

/** The signature orbits servers check on POST /oauth/register (app.proto RegisterApp). */
export function signRegistration(manifestUrl, server, timestamp) {
  return sign(null, Buffer.from(`orbits-app-registration\n${manifestUrl}\n${server}\n${timestamp}`), signingKey).toString('base64')
}

export function seal(text) {
  if (text == null) return null
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', secret, iv)
  const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()])
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')
}

export function open(sealed) {
  if (sealed == null) return null
  const b = Buffer.from(sealed, 'base64')
  const d = createDecipheriv('aes-256-gcm', secret, b.subarray(0, 12))
  d.setAuthTag(b.subarray(12, 28))
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8')
}

/** Short-lived signed links (settings pages): payload.mac. */
export function signLink(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
  return `${body}.${createHmac('sha256', secret).update(body).digest('base64url')}`
}

export function readLink(token) {
  const [body, mac] = String(token ?? '').split('.')
  if (!body || !mac) return null
  const want = createHmac('sha256', secret).update(body).digest()
  const got = Buffer.from(mac, 'base64url')
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString())
  return payload.exp > Date.now() ? payload : null
}
