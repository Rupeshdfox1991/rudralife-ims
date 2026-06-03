// Wraps bcrypt with the cost factor from config so we hash at consistent
// strength across the codebase.
import bcrypt from 'bcrypt'
import { config } from '../config.js'

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, config.bcryptCost)
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash)
}
