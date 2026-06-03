// ============================================================================
// MongoDB connection — single, lazy-initialised Mongoose connection used by
// every model. Closed gracefully on SIGINT/SIGTERM so dev restarts don't leak
// connections and prod shutdowns drain in-flight queries.
// ============================================================================

import mongoose from 'mongoose'
import { config } from './config.js'

let connected = false

export async function connectMongo(): Promise<void> {
  if (connected) return
  mongoose.set('strictQuery', true)
  // Avoid silent string→ObjectId casts in payloads; throw instead so bugs surface
  // at the boundary rather than corrupting indexes.
  mongoose.set('strictPopulate', true)
  await mongoose.connect(config.mongoUri, {
    // Reasonable defaults; Mongoose 8 reads server discovery automatically.
    serverSelectionTimeoutMS: 8_000,
    socketTimeoutMS: 30_000,
  })
  connected = true
  // eslint-disable-next-line no-console
  console.info('[db] mongo connected')

  const close = async (sig: string) => {
    // eslint-disable-next-line no-console
    console.info(`[db] received ${sig}, closing mongo`)
    await mongoose.connection.close(false)
    process.exit(0)
  }
  process.once('SIGINT', () => void close('SIGINT'))
  process.once('SIGTERM', () => void close('SIGTERM'))
}

export { mongoose }
