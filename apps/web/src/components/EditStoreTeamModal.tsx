// ============================================================================
// EditStoreTeamModal — assign recommenders / accountants / mala makers /
// helpers to a Location (Mumbai HQ or a retail outpost). Mirrors the
// Exhibition Edit-team flow; persisted via repo.setStoreTeam with a
// before/after audit log.
// ============================================================================

import { useState } from 'react'
import { useDb } from '@/data/store'
import { repo } from '@/data/repo'
import { Modal, Field } from '@/components/ui'
import { UserMultiSelect } from '@/pages/Exhibitions'
import type { Location, ID } from '@/lib/types'

export function EditStoreTeamModal({
  location,
  actor,
  onClose,
}: {
  location: Location
  actor: ID
  onClose: () => void
}) {
  const db = useDb()
  const [recIds, setRecIds] = useState<ID[]>(location.recommenderUserIds ?? [])
  const [accIds, setAccIds] = useState<ID[]>(location.accountantUserIds ?? [])
  const [makerIds, setMakerIds] = useState<ID[]>(location.malaMakerUserIds ?? [])
  const [helperIds, setHelperIds] = useState<ID[]>(location.helperUserIds ?? [])

  // Filter user pools by primary role (additionalRoles also count so the founder
  // can show up as a recommender — see `additionalRoles` on User).
  const hasRole = (u: { role: string; additionalRoles?: string[] }, role: string) =>
    u.role === role || !!u.additionalRoles?.includes(role)
  const recs = db.users.filter((u) => u.active && hasRole(u, 'recommender'))
  const accs = db.users.filter((u) => u.active && hasRole(u, 'accountant'))
  const makers = db.users.filter((u) => u.active && hasRole(u, 'mala_maker'))
  // Helpers list is strictly NON-team — anyone whose primary role isn't
  // recommender / accountant / mala_maker (and who doesn't carry it as an
  // additional role). Keeps the picker focused on warehouse / inspection /
  // support / store team / admin staff who might pitch in. Matches the
  // Exhibitions roster fix in Phase 5j for consistency.
  const helperCandidates = db.users.filter((u) =>
    u.active && !hasRole(u, 'recommender') && !hasRole(u, 'accountant') && !hasRole(u, 'mala_maker'),
  )

  const save = async () => {
    const r = await repo.setStoreTeam(location.id, {
      recommenderUserIds: recIds,
      accountantUserIds: accIds,
      malaMakerUserIds: makerIds,
      helperUserIds: helperIds,
    }, actor)
    if (!r.ok) { alert(r.error ?? 'Failed to update team.'); return }
    onClose()
  }

  return (
    <Modal open onClose={onClose} wide title={`Manage team — ${location.name}`} footer={<>
      <button className="btn-ghost" onClick={onClose}>Cancel</button>
      <button className="btn-primary" onClick={save}>Save team</button>
    </>}>
      <p className="text-sm text-ink-500 mb-3">
        Assign team members to this location. The roster drives the
        "Responsible team member" dropdown when reporting breakage, who sees
        this store in their nav, and (for retail outposts) who can accept
        inward dispatches via the per-recommender secret code.
      </p>
      <Field label="Recommenders" hint="Will appear in the store's inward acceptance + POS surfaces.">
        <UserMultiSelect users={recs} selected={recIds} onChange={setRecIds} />
      </Field>
      <Field label="Accountants" hint="Can ring bills on the store POS.">
        <UserMultiSelect users={accs} selected={accIds} onChange={setAccIds} />
      </Field>
      <Field label="Mala Makers" hint="Surfaces this store in the maker's nav and pre-fills the 'Responsible team member' dropdown when they report a breakage.">
        <UserMultiSelect users={makers} selected={makerIds} onChange={setMakerIds} />
      </Field>
      <Field label="Helpers" hint="Free-form additional roster — packers, stocking assistants, etc.">
        <UserMultiSelect users={helperCandidates} selected={helperIds} onChange={setHelperIds} />
      </Field>
      <div className="mt-2 text-[11px] text-ink-400">Changes are audit-logged with before / after rosters.</div>
    </Modal>
  )
}
