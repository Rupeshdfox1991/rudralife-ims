// ============================================================================
// Auth middleware — every protected route adds `preHandler: [requireAuth]`
// (or `requirePerm('foo.bar')`). The handler runs only if the JWT cookie is
// valid AND the user exists and is active.
//
// Routes that need a perm gate add `requirePerm('inventory.transition')` —
// returns 403 if the user's permission set doesn't include it.
// ============================================================================

import type { FastifyRequest, FastifyReply } from 'fastify'
import { User, type UserDoc } from '../models/User.js'
import { ACCESS_COOKIE_NAME } from '../utils/cookies.js'
import type { Permission } from '@rudralife/shared/rbac'

// Override @fastify/jwt's declared user type so the loaded Mongoose UserDoc
// attaches cleanly to req.user (instead of the JWT payload). The payload type
// stays available via the same module augmentation.
declare module '@fastify/jwt' {
  interface FastifyJWT {
    payload: { sub: string; kind?: 'access' | 'refresh' }
    user: UserDoc
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  const token = req.cookies[ACCESS_COOKIE_NAME]
  if (!token) {
    return reply.code(401).send({ error: 'Not authenticated.' })
  }
  let payload: { sub: string; kind?: string }
  try {
    payload = req.server.jwt.verify(token) as { sub: string; kind?: string }
  } catch {
    return reply.code(401).send({ error: 'Session expired. Please sign in again.' })
  }
  const user = await User.findById(payload.sub)
  if (!user || !user.active) {
    return reply.code(401).send({ error: 'Account inactive or removed.' })
  }
  req.user = user
}

export function requirePerm(perm: Permission) {
  return async function (req: FastifyRequest, reply: FastifyReply) {
    await requireAuth(req, reply)
    if (reply.sent) return
    if (!req.user?.hasPermission(perm)) {
      return reply.code(403).send({ error: `You don't have permission: ${perm}.` })
    }
  }
}
