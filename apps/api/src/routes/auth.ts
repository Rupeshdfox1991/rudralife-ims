// ============================================================================
// /api/auth — session lifecycle for the Rudralife team.
//
//   POST /api/auth/login    — email + password → access + refresh cookies
//   POST /api/auth/refresh  — refresh cookie → fresh access cookie
//   POST /api/auth/logout   — clears both cookies
//   GET  /api/auth/me       — current user + their effective permission set
// ============================================================================

import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { User } from '../models/User.js'
import { verifyPassword, hashPassword } from '../utils/passwords.js'
import { setAccessCookie, setRefreshCookie, clearAuthCookies, REFRESH_COOKIE_NAME } from '../utils/cookies.js'
import { config } from '../config.js'
import { requireAuth } from '../middleware/auth.js'

function ttlSeconds(ttl: string): number {
  // Tiny parser for our limited set of suffixes (m/h/d). Keeps zod schemas + cookie
  // max-age in lock-step with the JWT signer.
  const m = ttl.match(/^(\d+)([smhd])$/i)
  if (!m) return 900
  const n = Number(m[1])
  const unit = m[2].toLowerCase()
  return n * (unit === 's' ? 1 : unit === 'm' ? 60 : unit === 'h' ? 3600 : 86400)
}

const LoginBody = z.object({
  email: z.string().email(),
  password: z.string().min(1),
})

export async function authRoutes(app: FastifyInstance) {
  app.post('/auth/login', async (req, reply) => {
    const parsed = LoginBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Email and password are required.' })
    }
    const { email, password } = parsed.data
    const user = await User.findOne({ email: email.toLowerCase(), active: true })
    if (!user) {
      return reply.code(401).send({ error: 'Invalid email or password.' })
    }
    const ok = await verifyPassword(password, user.passwordHash as unknown as string)
    if (!ok) {
      await User.updateOne({ _id: user._id }, { $inc: { failedLoginCount: 1 } })
      return reply.code(401).send({ error: 'Invalid email or password.' })
    }

    const accessTtl = ttlSeconds(config.accessTokenTtl)
    const refreshTtl = ttlSeconds(config.refreshTokenTtl)
    const accessToken = app.jwt.sign({ sub: String(user._id), kind: 'access' }, { expiresIn: config.accessTokenTtl })
    const refreshToken = app.jwt.sign({ sub: String(user._id), kind: 'refresh' }, { expiresIn: config.refreshTokenTtl })

    setAccessCookie(reply, accessToken, { maxAgeSeconds: accessTtl })
    setRefreshCookie(reply, refreshToken, { maxAgeSeconds: refreshTtl })

    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date(), failedLoginCount: 0 } })

    return { user: user.toJSON(), permissions: user.permissions() }
  })

  app.post('/auth/refresh', async (req, reply) => {
    const refresh = req.cookies[REFRESH_COOKIE_NAME]
    if (!refresh) return reply.code(401).send({ error: 'No refresh token.' })
    let payload: { sub: string; kind: string }
    try {
      payload = app.jwt.verify(refresh) as { sub: string; kind: string }
    } catch {
      return reply.code(401).send({ error: 'Refresh token expired.' })
    }
    if (payload.kind !== 'refresh') {
      return reply.code(401).send({ error: 'Invalid refresh token kind.' })
    }
    const user = await User.findById(payload.sub)
    if (!user || !user.active) return reply.code(401).send({ error: 'Account inactive.' })

    // Rotate both cookies — the old refresh remains valid until exp but that's
    // acceptable for a single-tenant internal app. Phase 2 we can add a revoked
    // token list in Mongo to invalidate on rotation.
    const accessTtl = ttlSeconds(config.accessTokenTtl)
    const refreshTtl = ttlSeconds(config.refreshTokenTtl)
    const accessToken = app.jwt.sign({ sub: String(user._id), kind: 'access' }, { expiresIn: config.accessTokenTtl })
    const refreshToken = app.jwt.sign({ sub: String(user._id), kind: 'refresh' }, { expiresIn: config.refreshTokenTtl })
    setAccessCookie(reply, accessToken, { maxAgeSeconds: accessTtl })
    setRefreshCookie(reply, refreshToken, { maxAgeSeconds: refreshTtl })

    return { ok: true }
  })

  app.post('/auth/logout', async (_req, reply) => {
    clearAuthCookies(reply)
    return { ok: true }
  })

  app.get('/auth/me', { preHandler: [requireAuth] }, async (req) => {
    const user = req.user!
    return { user: user.toJSON(), permissions: user.permissions() }
  })

  // Self-serve password change. The user proves they know the current password
  // (defence against a stolen session being used to lock the real owner out),
  // and a fresh strong hash replaces the old one. New password must be ≥8 chars.
  const ChangePasswordBody = z.object({
    currentPassword: z.string().min(1),
    newPassword: z.string().min(8, 'New password must be at least 8 characters.'),
  })
  app.post('/auth/change-password', { preHandler: [requireAuth] }, async (req, reply) => {
    const parsed = ChangePasswordBody.safeParse(req.body)
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? 'Invalid payload.' })
    }
    const user = req.user!
    const ok = await verifyPassword(parsed.data.currentPassword, user.passwordHash as unknown as string)
    if (!ok) return reply.code(401).send({ error: 'Current password is incorrect.' })
    if (parsed.data.newPassword === parsed.data.currentPassword) {
      return reply.code(400).send({ error: 'New password must be different from current.' })
    }
    user.passwordHash = await hashPassword(parsed.data.newPassword) as unknown as never
    await user.save()
    return { ok: true }
  })
}
