// ============================================================================
// Users & Roles — full management module (Phase 5a).
//
//   Tab 1 — Users list (active by default, toggles for Inactive + Deleted)
//           Add User • Edit • Reset Password • Deactivate / Activate
//           Soft delete (reversible via Restore) • Hard delete (FK-protected)
//   Tab 2 — Permission matrix (read-only reference of role-level defaults)
//
// Permission UI is "Role + extra + revoke":
//   • Each role brings a green-tick default permission set
//   • Super admin can tick extras (+ blue) on top
//   • Super admin can revoke role-granted perms (− rose) per user
//   • Effective set = (role ∪ additional ∪ extra) − revoked  (computed server-side)
// ============================================================================

import { Check, Plus, KeyRound, UserPlus, UserCog, Pencil, Trash2, Power, Undo2, Search, AlertTriangle, ShieldCheck, ChevronRight } from 'lucide-react'
import { useDb } from '@/data/store'
import { PageHeader, Card, Chip, Avatar, Tabs, Modal, Field } from '@/components/ui'
import { ROLE_LABELS, ROLE_PERMISSIONS, type Permission } from '@/lib/rbac'
import { useMemo, useState } from 'react'
import type { Role, User } from '@/lib/types'
import { repo } from '@/data/repo'
import { useAuth } from '@/contexts/AuthContext'
import { refreshUsers } from '@/data/usersSync'
import { formatDate } from '@/lib/format'

const ALL_PERMS: Permission[] = [
  'dashboard.view', 'inventory.view', 'inventory.transition', 'procurement.manage', 'inspection.manage',
  'lab.manage', 'product.manage', 'combination.manage', 'exhibition.manage', 'exhibition.accept', 'exhibition.operate',
  'store.accept', 'store.operate',
  'pos.sell', 'pos.edit', 'pos.approve', 'reconciliation.manage', 'reconciliation.approve',
  'crm.view', 'crm.manage', 'feedback.manage', 'reports.view', 'reports.executive', 'users.manage', 'audit.view',
  'costs.view', 'help.view',
]
const ROLES = Object.keys(ROLE_LABELS) as Role[]

/** Group permissions by their dot-prefix for the per-user checkbox grid. */
const PERM_GROUPS: { label: string; perms: Permission[] }[] = [
  { label: 'Dashboard & navigation', perms: ['dashboard.view', 'help.view'] },
  { label: 'Inventory', perms: ['inventory.view', 'inventory.transition'] },
  { label: 'Procurement & Lab', perms: ['procurement.manage', 'inspection.manage', 'lab.manage'] },
  { label: 'Products', perms: ['product.manage', 'combination.manage'] },
  { label: 'Exhibitions & stores', perms: ['exhibition.manage', 'exhibition.accept', 'exhibition.operate', 'store.accept', 'store.operate'] },
  { label: 'POS', perms: ['pos.sell', 'pos.edit', 'pos.approve'] },
  { label: 'Reconciliation', perms: ['reconciliation.manage', 'reconciliation.approve'] },
  { label: 'Customers & feedback', perms: ['crm.view', 'crm.manage', 'feedback.manage'] },
  { label: 'Reports & audit', perms: ['reports.view', 'reports.executive', 'audit.view'] },
  { label: 'Sensitive (founder)', perms: ['costs.view', 'users.manage'] },
]

export default function Users() {
  const db = useDb()
  const { user: currentUser } = useAuth()
  const [tab, setTab] = useState<'users' | 'matrix'>('users')

  // Toggle visibility of inactive + soft-deleted rows; refresh from API with
  // the right query when the operator wants to see them.
  const [showInactive, setShowInactive] = useState(false)
  const [showDeleted, setShowDeleted] = useState(false)
  const [query, setQuery] = useState('')

  // Pull the right slice from the API when the toggles flip.
  const onTogglesChange = (inactive: boolean, deleted: boolean) => {
    setShowInactive(inactive); setShowDeleted(deleted)
    refreshUsers({ includeInactive: inactive || deleted, includeDeleted: deleted }).catch(() => {})
  }

  // Modal state for actions.
  const [addOpen, setAddOpen] = useState(false)
  const [editUser, setEditUser] = useState<User | null>(null)
  const [resetUser, setResetUser] = useState<User | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<{ user: User; mode: 'soft' | 'hard' } | null>(null)

  // Filtered list per UI toggles + search.
  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return db.users
      .filter((u) => {
        if (u.deletedAt) return showDeleted
        if (!u.active) return showInactive
        return true
      })
      .filter((u) => !q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q) || ROLE_LABELS[u.role].toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [db.users, showInactive, showDeleted, query])

  return (
    <div>
      <PageHeader
        title="Users & Roles"
        subtitle="Team directory, password resets, and the granular permission matrix."
        actions={
          <button className="btn-primary" onClick={() => setAddOpen(true)}>
            <UserPlus size={14} /> Add user
          </button>
        }
      />
      <Tabs
        tabs={[
          { id: 'users', label: 'Users', count: list.length },
          { id: 'matrix', label: 'Permission matrix' },
        ]}
        active={tab}
        onChange={setTab}
      />

      {tab === 'users' ? (
        <>
          {/* Filter row */}
          <Card className="p-3 mb-3 flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 flex-1 min-w-[200px]">
              <Search size={14} className="text-ink-400" />
              <input
                className="input flex-1"
                placeholder="Search by name, email, or role"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <label className="flex items-center gap-1.5 text-sm text-ink-700 cursor-pointer">
              <input type="checkbox" checked={showInactive} onChange={(e) => onTogglesChange(e.target.checked, showDeleted)} />
              Show inactive
            </label>
            <label className="flex items-center gap-1.5 text-sm text-rose-700 cursor-pointer">
              <input type="checkbox" checked={showDeleted} onChange={(e) => onTogglesChange(showInactive, e.target.checked)} />
              Show soft-deleted
            </label>
          </Card>

          <Card className="overflow-hidden">
            <div className="divide-y divide-ink-100">
              {list.length === 0 ? (
                <div className="px-4 py-8 text-center text-sm text-ink-400">No users match.</div>
              ) : list.map((u) => (
                <UserRow
                  key={u.id}
                  user={u}
                  isMe={u.id === currentUser?.id}
                  onEdit={() => setEditUser(u)}
                  onResetPassword={() => setResetUser(u)}
                  onSoftDelete={() => setConfirmDelete({ user: u, mode: 'soft' })}
                  onHardDelete={() => setConfirmDelete({ user: u, mode: 'hard' })}
                />
              ))}
            </div>
          </Card>
        </>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left">
                <th className="px-3 py-2 text-xs uppercase tracking-wide text-ink-400 sticky left-0 bg-white">Permission</th>
                {ROLES.map((r) => <th key={r} className="px-2 py-2 text-[10px] uppercase tracking-wide text-ink-400 text-center whitespace-nowrap">{ROLE_LABELS[r].split(' ')[0]}</th>)}
              </tr>
            </thead>
            <tbody>
              {ALL_PERMS.map((p) => (
                <tr key={p} className="border-t border-ink-100">
                  <td className="px-3 py-1.5 font-mono text-xs text-ink-700 sticky left-0 bg-white">{p}</td>
                  {ROLES.map((r) => (
                    <td key={r} className="px-2 py-1.5 text-center">
                      {ROLE_PERMISSIONS[r].includes(p) ? <Check size={14} className="text-emerald-500 mx-auto" /> : <span className="text-ink-200">·</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {addOpen && <AddUserModal onClose={() => setAddOpen(false)} />}
      {editUser && <EditUserModal user={editUser} onClose={() => setEditUser(null)} />}
      {resetUser && <ResetPasswordModal user={resetUser} onClose={() => setResetUser(null)} />}
      {confirmDelete && (
        <DeleteUserModal
          user={confirmDelete.user}
          mode={confirmDelete.mode}
          onClose={() => setConfirmDelete(null)}
        />
      )}
    </div>
  )
}

// ============================================================================
// User row — handles all the action buttons per status.
// ============================================================================
function UserRow({ user, isMe, onEdit, onResetPassword, onSoftDelete, onHardDelete }: {
  user: User
  isMe: boolean
  onEdit: () => void
  onResetPassword: () => void
  onSoftDelete: () => void
  onHardDelete: () => void
}) {
  const { user: actor } = useAuth()
  const isDeleted = !!user.deletedAt
  const customPerms = (user.extraPermissions?.length ?? 0) + (user.revokedPermissions?.length ?? 0)

  const onToggleActive = async () => {
    if (isMe) { alert("You can't deactivate yourself."); return }
    if (user.active) {
      const r = await repo.deactivateUser(user.id, actor!.id)
      if (!r.ok) alert(r.error)
    } else {
      const r = await repo.activateUser(user.id, actor!.id)
      if (!r.ok) alert(r.error)
    }
  }
  const onRestore = async () => {
    const r = await repo.restoreUser(user.id, actor!.id)
    if (!r.ok) alert(r.error)
    else refreshUsers({ includeInactive: true, includeDeleted: true }).catch(() => {})
  }

  return (
    <div className={`flex items-center gap-3 px-4 py-3 ${isDeleted ? 'opacity-60' : ''}`}>
      <Avatar user={user} size={38} />
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-ink-900 flex items-center gap-2">
          {user.name}
          {isMe && <Chip className="bg-amber-100 text-amber-700 text-[10px]">you</Chip>}
        </div>
        <div className="text-xs text-ink-500">{user.email}{user.phone ? ` · ${user.phone}` : ''}</div>
        {user.additionalRoles?.length ? (
          <div className="text-[11px] text-ink-400 mt-0.5">
            also: {user.additionalRoles.map((r) => ROLE_LABELS[r]).join(', ')}
          </div>
        ) : null}
      </div>
      <Chip className="bg-brand-50 text-brand-700">{ROLE_LABELS[user.role]}</Chip>
      {customPerms > 0 && (
        <span title="Has per-user permission overrides">
          <Chip className="bg-violet-100 text-violet-700 text-[10px]">
            <ShieldCheck size={11} /> {customPerms} override{customPerms === 1 ? '' : 's'}
          </Chip>
        </span>
      )}
      {isDeleted ? (
        <Chip className="bg-rose-100 text-rose-700">deleted {formatDate(user.deletedAt!)}</Chip>
      ) : (
        <Chip className={user.active ? 'bg-emerald-100 text-emerald-700' : 'bg-ink-100 text-ink-500'}>
          {user.active ? 'active' : 'inactive'}
        </Chip>
      )}

      <div className="flex items-center gap-1 shrink-0">
        {isDeleted ? (
          <>
            <button className="chip border border-emerald-200 text-emerald-700 hover:bg-emerald-50" onClick={onRestore} title="Restore">
              <Undo2 size={11} /> Restore
            </button>
            <button className="chip border border-rose-300 text-rose-700 hover:bg-rose-50" onClick={onHardDelete} title="Permanently delete">
              <Trash2 size={11} /> Hard delete
            </button>
          </>
        ) : (
          <>
            <button className="chip border border-ink-200 text-ink-700 hover:bg-ink-50" onClick={onEdit} title="Edit user + permissions">
              <Pencil size={11} /> Edit
            </button>
            <button className="chip border border-ink-200 text-ink-700 hover:bg-ink-50" onClick={onResetPassword} title="Reset password">
              <KeyRound size={11} /> Reset
            </button>
            <button
              className="chip border border-amber-200 text-amber-700 hover:bg-amber-50"
              onClick={onToggleActive}
              disabled={isMe}
              title={isMe ? "Can't deactivate yourself" : user.active ? 'Deactivate' : 'Activate'}
            >
              <Power size={11} /> {user.active ? 'Deactivate' : 'Activate'}
            </button>
            <button
              className="chip border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-50"
              onClick={onSoftDelete}
              disabled={isMe}
              title={isMe ? "Can't delete yourself" : 'Soft delete'}
            >
              <Trash2 size={11} /> Delete
            </button>
          </>
        )}
      </div>
    </div>
  )
}

// ============================================================================
// Add User modal
// ============================================================================
function AddUserModal({ onClose }: { onClose: () => void }) {
  const { user: actor } = useAuth()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [role, setRole] = useState<Role>('store_team')
  const [secretCode, setSecretCode] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState('')

  const submit = async () => {
    setErr('')
    if (!name.trim() || !email.trim()) { setErr('Name and email are required.'); return }
    if (password.length < 8) { setErr('Password must be at least 8 characters.'); return }
    if (password !== confirm) { setErr('Passwords do not match.'); return }
    try {
      await repo.createUser({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || undefined,
        role,
        secretCode: role === 'recommender' ? (secretCode.trim() || undefined) : undefined,
        active: true,
        password,
      }, actor!.id)
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to create user.')
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Add user"
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={!name || !email || !password} onClick={submit}>
          <UserPlus size={14} /> Create user
        </button>
      </>}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Full name *"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Anita Sharma" /></Field>
        <Field
          label="Email * (login + notifications)"
          hint="Use the user's personal or work email — this is what they sign in with and where system notifications (feedback digests, etc.) are sent to them. Outbound emails are sent FROM the company's email account."
        >
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="e.g. anita.sharma@gmail.com" />
        </Field>
        <Field label="Phone"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 …" /></Field>
        <Field label="Role">
          <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
          </select>
        </Field>
        {role === 'recommender' && (
          <Field
            label="Recommender PIN (walk-in / website bill edits + returns)"
            hint="Used to authorise bill edits and returns on walk-in, website, and Mumbai HQ sales. For exhibition or retail-store sales, a SEPARATE per-event / per-store code is set on the Exhibitions / Stores page when this recommender is rostered there."
          >
            <input className="input" value={secretCode} onChange={(e) => setSecretCode(e.target.value)} placeholder="e.g. 4321" />
          </Field>
        )}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <Field label="Initial password *">
          <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="min 8 characters" />
        </Field>
        <Field label="Confirm password *">
          <input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </Field>
      </div>
      <p className="text-[11px] text-ink-400 mt-2">
        Permissions follow the role's default. Use "Edit" after creation to grant extras or revoke specific perms.
      </p>
      {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
    </Modal>
  )
}

// ============================================================================
// Edit User modal — Details + Permissions sub-tabs.
// ============================================================================
function EditUserModal({ user, onClose }: { user: User; onClose: () => void }) {
  const { user: actor } = useAuth()
  const [sub, setSub] = useState<'details' | 'perms'>('details')

  const [name, setName] = useState(user.name)
  const [email, setEmail] = useState(user.email)
  const [phone, setPhone] = useState(user.phone ?? '')
  const [role, setRole] = useState<Role>(user.role)
  const [additionalRoles, setAdditionalRoles] = useState<Role[]>(user.additionalRoles ?? [])
  const [secretCode, setSecretCode] = useState(user.secretCode ?? '')
  const [extra, setExtra] = useState<Set<Permission>>(new Set(user.extraPermissions as Permission[] ?? []))
  const [revoked, setRevoked] = useState<Set<Permission>>(new Set(user.revokedPermissions as Permission[] ?? []))
  const [err, setErr] = useState('')

  // Live preview of the effective permission set with current draft.
  const effective = useMemo(() => {
    const set = new Set<Permission>(ROLE_PERMISSIONS[role] ?? [])
    additionalRoles.forEach((r) => ROLE_PERMISSIONS[r]?.forEach((p) => set.add(p)))
    extra.forEach((p) => set.add(p))
    revoked.forEach((p) => set.delete(p))
    return set
  }, [role, additionalRoles, extra, revoked])

  const toggleExtra = (p: Permission) => {
    setExtra((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n })
    setRevoked((s) => { const n = new Set(s); n.delete(p); return n })
  }
  const toggleRevoked = (p: Permission) => {
    setRevoked((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n })
    setExtra((s) => { const n = new Set(s); n.delete(p); return n })
  }

  const toggleAdditional = (r: Role) => {
    setAdditionalRoles((rs) => rs.includes(r) ? rs.filter((x) => x !== r) : [...rs, r])
  }

  const emailChanged = email.trim().toLowerCase() !== user.email.toLowerCase()
  const save = async () => {
    setErr('')
    if (emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setErr('Enter a valid email address.')
      return
    }
    try {
      await repo.updateUser(user.id, {
        name: name.trim(),
        email: emailChanged ? email.trim().toLowerCase() : undefined,
        phone: phone.trim() || undefined,
        role,
        additionalRoles: additionalRoles.length > 0 ? additionalRoles : undefined,
        secretCode: secretCode.trim() || undefined,
        extraPermissions: [...extra],
        revokedPermissions: [...revoked],
      }, actor!.id)
      onClose()
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to save.')
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      wide
      title={`Edit user — ${user.name}`}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" onClick={save}><UserCog size={14} /> Save changes</button>
      </>}
    >
      <div className="flex gap-1 border-b border-ink-100 mb-3">
        <button
          className={`px-3 py-1.5 text-sm border-b-2 ${sub === 'details' ? 'border-brand-500 text-brand-700 font-semibold' : 'border-transparent text-ink-500'}`}
          onClick={() => setSub('details')}
        >Details</button>
        <button
          className={`px-3 py-1.5 text-sm border-b-2 ${sub === 'perms' ? 'border-brand-500 text-brand-700 font-semibold' : 'border-transparent text-ink-500'}`}
          onClick={() => setSub('perms')}
        >Permissions <span className="text-[10px] text-ink-400 ml-1">{effective.size} active</span></button>
      </div>

      {sub === 'details' && emailChanged && (
        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 mb-3 flex gap-2">
          <AlertTriangle size={14} className="shrink-0 mt-0.5" />
          You're changing this user's login email. After save, they'll need to use the new address ({email.trim().toLowerCase()}) to sign in.
        </div>
      )}

      {sub === 'details' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
            <Field label="Phone"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 …" /></Field>
            <Field
              label="Email (login + notifications)"
              hint="Use the user's personal or work email — this is what they sign in with and where system notifications addressed to them are sent."
            >
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Primary role">
              <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}
              </select>
            </Field>
            {(role === 'recommender' || additionalRoles.includes('recommender')) && (
              <Field
                label="Recommender PIN (walk-in / website only)"
                hint="Authorises bill edits + returns on walk-in / website / Mumbai sales. Per-exhibition and per-store codes are managed separately on the Exhibitions and Stores pages."
              >
                <input className="input" value={secretCode} onChange={(e) => setSecretCode(e.target.value)} placeholder="e.g. 4321" />
              </Field>
            )}
          </div>
          <Field
            label="Additional roles"
            hint="The user gets the union of all role permissions. Use sparingly — e.g. a founder who also pitches as a recommender."
          >
            <div className="flex flex-wrap gap-1.5">
              {ROLES.filter((r) => r !== role).map((r) => {
                const active = additionalRoles.includes(r)
                return (
                  <button
                    key={r}
                    className={`chip ${active ? 'bg-brand-100 text-brand-700 border-brand-200' : 'border border-ink-200 text-ink-600 hover:bg-ink-50'}`}
                    onClick={() => toggleAdditional(r)}
                  >
                    {active && <Check size={11} />} {ROLE_LABELS[r]}
                  </button>
                )
              })}
            </div>
          </Field>
          {(role === 'recommender' || additionalRoles.includes('recommender')) && (
            <PerEventCodesSummary userId={user.id} />
          )}
        </div>
      ) : (
        <PermissionsEditor
          role={role}
          additionalRoles={additionalRoles}
          extra={extra}
          revoked={revoked}
          onToggleExtra={toggleExtra}
          onToggleRevoked={toggleRevoked}
        />
      )}
      {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
    </Modal>
  )
}

// ============================================================================
// Permissions editor — checkbox grid grouped by category.
//
// State legend per permission:
//   ◯  baseOff  — role doesn't grant it; admin can add as extra
//   ✓  baseOn   — role grants it; admin can revoke
//   +  extra    — added on top of role
//   −  revoked  — role grants it but admin removed it
// ============================================================================
function PermissionsEditor({ role, additionalRoles, extra, revoked, onToggleExtra, onToggleRevoked }: {
  role: Role
  additionalRoles: Role[]
  extra: Set<Permission>
  revoked: Set<Permission>
  onToggleExtra: (p: Permission) => void
  onToggleRevoked: (p: Permission) => void
}) {
  const base = useMemo(() => {
    const set = new Set<Permission>(ROLE_PERMISSIONS[role] ?? [])
    additionalRoles.forEach((r) => ROLE_PERMISSIONS[r]?.forEach((p) => set.add(p)))
    return set
  }, [role, additionalRoles])

  return (
    <div>
      <div className="rounded-xl bg-ink-50 border border-ink-100 p-3 text-xs text-ink-600 mb-3 flex gap-2">
        <AlertTriangle size={14} className="text-ink-400 shrink-0 mt-0.5" />
        <div>
          Permissions come from the user's role(s). Click a green check to <strong>revoke</strong> it for this user only.
          Click an empty cell to <strong>grant</strong> it as an extra.
          <div className="mt-1 flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1"><Check size={11} className="text-emerald-500" /> from role</span>
            <span className="inline-flex items-center gap-1"><Plus size={11} className="text-violet-600" /> extra granted</span>
            <span className="inline-flex items-center gap-1"><span className="text-rose-600 font-bold">−</span> revoked</span>
          </div>
        </div>
      </div>
      <div className="space-y-3">
        {PERM_GROUPS.map((g) => (
          <div key={g.label}>
            <div className="text-xs uppercase tracking-wide text-ink-400 mb-1.5">{g.label}</div>
            <div className="grid grid-cols-2 gap-1.5">
              {g.perms.map((p) => {
                const isBase = base.has(p)
                const isExtra = extra.has(p)
                const isRevoked = revoked.has(p)
                const effective = (isBase || isExtra) && !isRevoked
                let bg = 'border border-ink-200 text-ink-500 hover:bg-ink-50'
                let icon: React.ReactNode = <span className="inline-block w-3" />
                if (effective && isExtra) { bg = 'bg-violet-50 border border-violet-300 text-violet-800'; icon = <Plus size={12} className="text-violet-600" /> }
                else if (effective) { bg = 'bg-emerald-50 border border-emerald-300 text-emerald-800'; icon = <Check size={12} className="text-emerald-600" /> }
                else if (isRevoked) { bg = 'bg-rose-50 border border-rose-300 text-rose-800'; icon = <span className="text-rose-600 font-bold w-3 text-center">−</span> }

                return (
                  <button
                    key={p}
                    onClick={() => (isBase ? onToggleRevoked(p) : onToggleExtra(p))}
                    className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-mono ${bg}`}
                    title={isBase
                      ? (isRevoked ? 'Click to restore (role grants this)' : 'Click to revoke for this user')
                      : (isExtra ? 'Click to remove extra grant' : 'Click to grant as extra')}
                  >
                    {icon}
                    <span className="text-xs">{p}</span>
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ============================================================================
// Reset Password modal
// ============================================================================
function ResetPasswordModal({ user, onClose }: { user: User; onClose: () => void }) {
  const { user: actor } = useAuth()
  const [pwd, setPwd] = useState('')
  const [confirm, setConfirm] = useState('')
  const [err, setErr] = useState('')

  const submit = async () => {
    setErr('')
    if (pwd.length < 8) { setErr('Password must be at least 8 characters.'); return }
    if (pwd !== confirm) { setErr('Passwords do not match.'); return }
    const r = await repo.resetUserPassword(user.id, pwd, actor!.id)
    if (!r.ok) setErr(r.error ?? 'Failed to reset.')
    else onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Reset password — ${user.name}`}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-primary" disabled={pwd.length < 8 || pwd !== confirm} onClick={submit}>
          <KeyRound size={14} /> Reset password
        </button>
      </>}
    >
      <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-800 mb-3 flex gap-2">
        <ShieldCheck size={14} className="shrink-0 mt-0.5" />
        Share the new password with <strong>{user.name}</strong> via a trusted channel (WhatsApp / verbal). They can change it themselves at Settings → Change Password after logging in.
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="New password *"><input className="input" type="password" value={pwd} onChange={(e) => setPwd(e.target.value)} placeholder="min 8 characters" autoFocus /></Field>
        <Field label="Confirm *"><input className="input" type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} /></Field>
      </div>
      {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
    </Modal>
  )
}

// ============================================================================
// Delete confirmation — soft vs hard. Different copy + different repo call.
// ============================================================================
function DeleteUserModal({ user, mode, onClose }: { user: User; mode: 'soft' | 'hard'; onClose: () => void }) {
  const { user: actor } = useAuth()
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const submit = async () => {
    setBusy(true); setErr('')
    const r = mode === 'soft'
      ? await repo.softDeleteUser(user.id, actor!.id)
      : await repo.hardDeleteUser(user.id, actor!.id)
    setBusy(false)
    if (!r.ok) setErr(r.error ?? 'Failed.')
    else onClose()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'soft' ? `Soft-delete ${user.name}?` : `Permanently delete ${user.name}?`}
      footer={<>
        <button className="btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn-danger" disabled={busy} onClick={submit}>
          <Trash2 size={14} /> {mode === 'soft' ? 'Soft delete' : 'Hard delete'}
        </button>
      </>}
    >
      {mode === 'soft' ? (
        <div className="space-y-2 text-sm text-ink-700">
          <p>
            The user disappears from the default users list, can't log in, and their sale/dispatch/audit references stay intact.
          </p>
          <p className="text-ink-500 text-xs">
            Toggle "Show soft-deleted" on this page to restore them later if needed.
          </p>
        </div>
      ) : (
        <div className="space-y-2 text-sm text-ink-700">
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-rose-800 flex gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            This deletes the user row from the database. It's blocked when the user has audit log entries, sales, dispatches, or exhibition-roster references — use soft-delete for staff with history.
          </div>
          <p className="text-ink-500 text-xs">
            Reserved for typo / test accounts. There's no undo.
          </p>
        </div>
      )}
      {err && <div className="mt-2 text-sm text-red-600">{err}</div>}
    </Modal>
  )
}

// ============================================================================
// Per-event + per-store codes summary — read-only panel surfaced on a
// recommender's Edit profile so the founder can see at a glance where this
// user has secret PINs set. Links to the manage page for each.
// ============================================================================
function PerEventCodesSummary({ userId }: { userId: string }) {
  const db = useDb()
  // Exhibitions where this user is rostered as a recommender.
  const exhibitions = db.exhibitions.filter((ex) => ex.recommenderUserIds?.includes(userId))
  // Retail stores where this user is rostered as a recommender (Mumbai HQ skipped
  // since it doesn't use per-store codes — that's the walk-in PIN above).
  const stores = db.locations.filter((l) =>
    l.type === 'retail_store' && l.id !== 'loc_mum' && l.recommenderUserIds?.includes(userId)
  )

  if (exhibitions.length === 0 && stores.length === 0) {
    return (
      <Field label="Per-event / per-store PINs">
        <div className="rounded-xl border border-ink-100 px-3 py-2 text-xs text-ink-500">
          This user isn't rostered on any exhibition or retail store yet. Once they're added to one, set their per-event/per-store PIN from that page.
        </div>
      </Field>
    )
  }

  const Row = ({ name, hasCode, manageHref }: { name: string; hasCode: boolean; manageHref: string }) => (
    <a href={manageHref} className="flex items-center gap-2 rounded-xl border border-ink-100 px-3 py-1.5 hover:bg-ink-50 group">
      <span className="text-sm text-ink-800 flex-1 min-w-0 truncate">{name}</span>
      {hasCode
        ? <Chip className="bg-emerald-100 text-emerald-700"><KeyRound size={11} /> set</Chip>
        : <Chip className="bg-ink-100 text-ink-500">not set</Chip>}
      <ChevronRight size={14} className="text-ink-300 group-hover:text-ink-500" />
    </a>
  )

  return (
    <Field
      label="Per-event / per-store PINs"
      hint="Read-only summary. Manage each PIN from the Exhibitions or Stores page when this user is rostered there."
    >
      <div className="space-y-2">
        {exhibitions.length > 0 && (
          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-400 mb-1">Exhibitions ({exhibitions.length})</div>
            <div className="space-y-1">
              {exhibitions.map((ex) => {
                const hasCode = (ex.recommenderCodes ?? []).some((c) => c.userId === userId)
                return <Row key={ex.id} name={`${ex.name} · ${ex.city}`} hasCode={hasCode} manageHref={`/exhibitions/${ex.id}/team`} />
              })}
            </div>
          </div>
        )}
        {stores.length > 0 && (
          <div>
            <div className="text-[11px] uppercase tracking-wide text-ink-400 mb-1">Retail stores ({stores.length})</div>
            <div className="space-y-1">
              {stores.map((s) => {
                const hasCode = (s.recommenderCodes ?? []).some((c) => c.userId === userId)
                return <Row key={s.id} name={`${s.name}${s.city ? ` · ${s.city}` : ''}`} hasCode={hasCode} manageHref={`/stores/${s.id}/team`} />
              })}
            </div>
          </div>
        )}
      </div>
    </Field>
  )
}
