// ============================================================================
// Feedback sync — Phase 4c-5b. Boot fetch populates db.feedback so every
// existing selector (FeedbackInbox, recommenderFeedbackStats, the public
// /feedback/:saleId page that reads the local row to render the form before
// posting) keeps working unchanged.
//
// Writes — recordFeedbackRequestSent / submitFeedback / respondToFeedback /
// recordFeedbackDigestSent / resolveFeedback all go through the API.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { Feedback } from '@/lib/types'

interface ListResponse { feedback: Feedback[] }

export async function refreshFeedback(): Promise<void> {
  try {
    const res = await api.get<ListResponse>('/api/feedback?limit=2000')
    update((db) => {
      db.feedback = res.feedback.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[feedback] refresh failed', e)
  }
}

export function upsertLocalFeedback(f: Feedback): void {
  update((db) => {
    const n = strip(f)
    const i = db.feedback.findIndex((x) => x.id === n.id)
    if (i === -1) db.feedback.push(n)
    else db.feedback[i] = n
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
