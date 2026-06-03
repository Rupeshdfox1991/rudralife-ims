// ============================================================================
// Lab pipeline sync — Phase 4c-6b. Boot fetch populates db.inspectionRequests
// + db.testingRequests + db.labBatches so every selector (RRTL lab page, NT
// inventory drill-down, inspection queue) keeps working unchanged.
//
// Writes — repo.createInspectionRequest / inspectSession / createTestingRequest
// / claimBatch / releaseBatch / rejectRequestLot / rejectBeadsAtLab /
// certifyBeads — all go through the API and mirror via the upsert helpers
// here. Cross-collection effects (Lot state changes, new Beads/Certificates)
// are background-refreshed by the caller via refreshProcurement + refreshBeads.
// ============================================================================

import { update } from './store'
import { api, ApiError } from '@/lib/apiClient'
import type { InspectionRequest, TestingRequest, LabBatch } from '@/lib/types'

interface InspectionRes { inspectionRequests: InspectionRequest[] }
interface TestingRes { testingRequests: TestingRequest[] }
interface LabBatchRes { labBatches: LabBatch[] }

export async function refreshLab(): Promise<void> {
  try {
    const [i, t, b] = await Promise.all([
      api.get<InspectionRes>('/api/inspection-requests'),
      api.get<TestingRes>('/api/testing-requests'),
      api.get<LabBatchRes>('/api/lab-batches'),
    ])
    update((db) => {
      db.inspectionRequests = i.inspectionRequests.map(strip)
      db.testingRequests = t.testingRequests.map(strip)
      db.labBatches = b.labBatches.map(strip)
    })
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return
    // eslint-disable-next-line no-console
    console.warn('[lab] refresh failed', e)
  }
}

export function upsertLocalInspectionRequest(r: InspectionRequest): void {
  update((db) => {
    const n = strip(r)
    const i = db.inspectionRequests.findIndex((x) => x.id === n.id)
    if (i === -1) db.inspectionRequests.push(n)
    else db.inspectionRequests[i] = n
  })
}

export function upsertLocalTestingRequest(r: TestingRequest): void {
  update((db) => {
    const n = strip(r)
    const i = db.testingRequests.findIndex((x) => x.id === n.id)
    if (i === -1) db.testingRequests.push(n)
    else db.testingRequests[i] = n
  })
}

export function upsertLocalLabBatch(b: LabBatch): void {
  update((db) => {
    const n = strip(b)
    const i = db.labBatches.findIndex((x) => x.id === n.id)
    if (i === -1) db.labBatches.push(n)
    else db.labBatches[i] = n
  })
}

function strip<T extends { id?: string; _id?: string }>(doc: T): T {
  const { _id: mongoId, ...rest } = doc as T & { _id?: string }
  return { ...rest, id: doc.id ?? mongoId } as T
}
