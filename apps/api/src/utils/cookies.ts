// ============================================================================
// HttpOnly cookie helpers — keep refresh tokens out of JavaScript reach so a
// stored-XSS bug can't lift a user's session. Access tokens are short-lived
// (15m by default) and travel in the same cookies too for simplicity.
// ============================================================================

import type { FastifyReply } from 'fastify'
import { config } from '../config.js'

const COOKIE_ACCESS = 'rl_access'
const COOKIE_REFRESH = 'rl_refresh'

interface SetCookieOpts {
  /** Cookie max-age in seconds. Refresh cookies live longer than access. */
  maxAgeSeconds: number
  /** Used to scope cookies in production behind a reverse proxy. */
  domain?: string
}

function baseOpts() {
  return {
    httpOnly: true,
    sameSite: config.isProd() ? ('strict' as const) : ('lax' as const),
    secure: config.isProd(),
    path: '/',
  }
}

export function setAccessCookie(reply: FastifyReply, token: string, opts: SetCookieOpts) {
  reply.setCookie(COOKIE_ACCESS, token, {
    ...baseOpts(),
    maxAge: opts.maxAgeSeconds,
    domain: opts.domain,
  })
}

export function setRefreshCookie(reply: FastifyReply, token: string, opts: SetCookieOpts) {
  reply.setCookie(COOKIE_REFRESH, token, {
    ...baseOpts(),
    maxAge: opts.maxAgeSeconds,
    domain: opts.domain,
  })
}

export function clearAuthCookies(reply: FastifyReply, domain?: string) {
  reply.clearCookie(COOKIE_ACCESS, { ...baseOpts(), domain })
  reply.clearCookie(COOKIE_REFRESH, { ...baseOpts(), domain })
}

export const ACCESS_COOKIE_NAME = COOKIE_ACCESS
export const REFRESH_COOKIE_NAME = COOKIE_REFRESH
