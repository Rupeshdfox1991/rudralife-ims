// ============================================================================
// Runtime configuration — single source of truth for env vars. Throws at boot
// if a required value is missing so the API never starts in a half-configured
// state. Every other module imports from here, never from process.env directly.
// ============================================================================

import { config as loadEnv } from 'dotenv'
import { resolve as resolvePath } from 'node:path'

// Load .env from the api directory (or project root, falling back) at module init.
loadEnv({ path: resolvePath(process.cwd(), '.env') })

function required(name: string): string {
  const v = process.env[name]
  if (!v || v.trim() === '') {
    throw new Error(`Missing required env var: ${name}`)
  }
  return v
}

function optional(name: string, fallback: string): string {
  const v = process.env[name]
  return v && v.trim() !== '' ? v : fallback
}

export const config = {
  nodeEnv: optional('NODE_ENV', 'development') as 'development' | 'production' | 'test',
  port: Number(optional('PORT', '4000')),
  host: optional('HOST', '0.0.0.0'),

  /** Mongo connection string. In Docker compose this points at the `mongo` service. */
  mongoUri: required('MONGODB_URI'),

  /** Secret used to sign access tokens (JWT). Keep different per environment. */
  jwtSecret: required('JWT_SECRET'),
  /** Access token lifetime (short). Refresh token rotation handles longer sessions. */
  accessTokenTtl: optional('ACCESS_TOKEN_TTL', '15m'),
  /** Refresh token lifetime — the cookie's max-age. */
  refreshTokenTtl: optional('REFRESH_TOKEN_TTL', '14d'),

  /** Public URL where the web app is hosted; used to set the cookie domain in prod. */
  webOrigin: optional('WEB_ORIGIN', 'http://localhost:5190'),

  /** Bcrypt cost factor. 12 = ~250ms on modern hardware. */
  bcryptCost: Number(optional('BCRYPT_COST', '12')),

  /** When true the API mints HTTP cookies with Secure=true and SameSite=None. */
  isProd: () => config.nodeEnv === 'production',
} as const
