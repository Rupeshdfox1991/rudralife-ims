// ============================================================================
// API entrypoint — wires Fastify, plugins, routes, then starts listening.
//
// Plugins ordering matters:
//   1. cookie  — required by auth (reads rl_access from req.cookies)
//   2. jwt     — installs req.server.jwt.{sign,verify}; reads cookie name too
//   3. cors    — must come BEFORE routes so preflight responses pass through
//
// Routes are mounted under /api/* so nginx in prod just proxies /api to here.
// ============================================================================

import Fastify from 'fastify'
import cookie from '@fastify/cookie'
import jwt from '@fastify/jwt'
import cors from '@fastify/cors'
import { config } from './config.js'
import { connectMongo } from './db.js'
import { authRoutes } from './routes/auth.js'
import { usersRoutes } from './routes/users.js'
import { customersRoutes } from './routes/customers.js'
import { vendorsRoutes } from './routes/vendors.js'
import { locationsRoutes } from './routes/locations.js'
import { batchesRoutes } from './routes/batches.js'
import { lotsRoutes } from './routes/lots.js'
import { beadsRoutes } from './routes/beads.js'
import { certificatesRoutes } from './routes/certificates.js'
import { movementsRoutes } from './routes/movements.js'
import { auditRoutes } from './routes/audit.js'
import { salesRoutes } from './routes/sales.js'
import { catalogRoutes } from './routes/catalog.js'
import { exhibitionsRoutes } from './routes/exhibitions.js'
import { discrepanciesRoutes } from './routes/discrepancies.js'
import { feedbackRoutes } from './routes/feedback.js'
import { dispatchesRoutes } from './routes/dispatches.js'
import { labRoutes } from './routes/lab.js'
import { importsRoutes } from './routes/imports.js'
import { ACCESS_COOKIE_NAME } from './utils/cookies.js'

async function main() {
  await connectMongo()

  const app = Fastify({
    logger: { level: config.isProd() ? 'info' : 'debug' },
    trustProxy: true, // important behind nginx
  })

  await app.register(cookie, { secret: config.jwtSecret })

  await app.register(jwt, {
    secret: config.jwtSecret,
    // Sourcing from cookies on every request means the web app doesn't ever see
    // the raw token. The cookie set in /auth/login is httpOnly so a stored-XSS
    // can't lift it either.
    cookie: { cookieName: ACCESS_COOKIE_NAME, signed: false },
  })

  await app.register(cors, {
    origin: config.webOrigin.split(',').map((s) => s.trim()),
    credentials: true,
  })

  // Health probe — used by docker-compose healthchecks + nginx.
  app.get('/api/health', async () => ({ ok: true, ts: new Date().toISOString() }))

  await app.register(async (scoped) => {
    await scoped.register(authRoutes)
    await scoped.register(usersRoutes)
    await scoped.register(customersRoutes)
    await scoped.register(vendorsRoutes)
    await scoped.register(locationsRoutes)
    await scoped.register(batchesRoutes)
    await scoped.register(lotsRoutes)
    await scoped.register(beadsRoutes)
    await scoped.register(certificatesRoutes)
    await scoped.register(movementsRoutes)
    await scoped.register(auditRoutes)
    await scoped.register(salesRoutes)
    await scoped.register(catalogRoutes)
    await scoped.register(exhibitionsRoutes)
    await scoped.register(discrepanciesRoutes)
    await scoped.register(feedbackRoutes)
    await scoped.register(dispatchesRoutes)
    await scoped.register(labRoutes)
    await scoped.register(importsRoutes)
  }, { prefix: '/api' })

  await app.listen({ port: config.port, host: config.host })
  app.log.info(`api listening on http://${config.host}:${config.port}`)
}

main().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('[boot] fatal', err)
  process.exit(1)
})
