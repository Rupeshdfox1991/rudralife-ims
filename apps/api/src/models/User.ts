// ============================================================================
// User model — staff accounts for the Rudralife team. Roles + additional roles
// match the Permission enum in @rudralife/shared, so authz decisions are
// computed identically on the API and the web.
// ============================================================================

import { Schema, model, type InferSchemaType, type Model, type HydratedDocument } from 'mongoose'
import { nanoid } from 'nanoid'
import { ROLE_PERMISSIONS, type Permission } from '@rudralife/shared/rbac'
import type { Role } from '@rudralife/shared/types'

const ROLES: Role[] = [
  'founder', 'admin', 'warehouse_manager', 'store_team', 'inspection_team',
  'lab_team', 'recommender', 'accountant', 'mala_maker', 'support',
]

const UserSchema = new Schema(
  {
    // String UUID-ish id mirrors the existing web seed (`u_founder`) so the
    // already-built UI keeps rendering names by id without translation.
    _id: { type: String, default: () => `u_${nanoid(10)}` },

    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true, unique: true, index: true },
    /** Bcrypt hash; the API never returns this on the wire (see `.transform` below). */
    passwordHash: { type: String, required: true },
    phone: { type: String, trim: true },

    role: { type: String, enum: ROLES, required: true },
    /** Secondary roles — e.g. founder who also pitches as recommender. */
    additionalRoles: { type: [String], enum: ROLES, default: [] },

    active: { type: Boolean, default: true, index: true },

    /** Exhibition / store rosters carry over from the web seed shape. */
    exhibitionIds: { type: [String], default: [] },
    /** Recommender PIN used to authorise bill edits / discrepancies. */
    secretCode: { type: String },
    avatarColor: { type: String },

    /** Extra permissions granted on top of the role's default set (additive). */
    extraPermissions: { type: [String], default: [] },
    /** Permissions revoked from the role's default set (subtractive). */
    revokedPermissions: { type: [String], default: [] },

    /** Soft delete — super admin removed but audit/FK refs preserved. */
    deletedAt: { type: Date, index: true },
    deletedByUserId: { type: String, ref: 'User' },

    /** Audit fields for the founder. */
    lastLoginAt: { type: Date },
    failedLoginCount: { type: Number, default: 0 },
  },
  {
    timestamps: { createdAt: 'createdAt', updatedAt: 'updatedAt' },
    toJSON: {
      virtuals: true,
      transform: (_doc, ret: Record<string, unknown>) => {
        // Never leak the bcrypt hash to the wire.
        delete ret.passwordHash
        delete ret.__v
        return ret
      },
    },
  },
)

UserSchema.virtual('id').get(function (this: { _id: string }) { return this._id })

/**
 * Effective permission set:
 *   (role's default ∪ each additionalRole's default ∪ extraPermissions) − revokedPermissions
 *
 * Roles still drive the base set — that's the bulk of the policy. The
 * super-admin checkbox UI just adds (extra) or removes (revoked) specific
 * permissions on top, so the model stays comprehensible.
 */
UserSchema.methods.permissions = function (this: {
  role: Role
  additionalRoles: Role[]
  extraPermissions?: string[]
  revokedPermissions?: string[]
}): Permission[] {
  const set = new Set<Permission>(ROLE_PERMISSIONS[this.role] ?? [])
  this.additionalRoles?.forEach((r) => ROLE_PERMISSIONS[r]?.forEach((p) => set.add(p)))
  this.extraPermissions?.forEach((p) => set.add(p as Permission))
  this.revokedPermissions?.forEach((p) => set.delete(p as Permission))
  return [...set]
}

UserSchema.methods.hasPermission = function (this: { permissions: () => Permission[] }, perm: Permission): boolean {
  return this.permissions().includes(perm)
}

// Methods exposed on every loaded user — must match the .methods.* assignments above.
interface UserMethods {
  permissions(): Permission[]
  hasPermission(p: Permission): boolean
}

// What a loaded user looks like in memory: schema fields + Mongoose document
// machinery (toJSON, save, etc.) + our custom methods.
export type UserDoc = HydratedDocument<InferSchemaType<typeof UserSchema>, UserMethods>

export const User: Model<InferSchemaType<typeof UserSchema>, {}, UserMethods> =
  model<InferSchemaType<typeof UserSchema>, Model<InferSchemaType<typeof UserSchema>, {}, UserMethods>>('User', UserSchema)
