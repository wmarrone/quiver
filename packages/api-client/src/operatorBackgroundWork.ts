import type {
  OperatorBackgroundWorkListResponse,
  OperatorPlannerSnapshotDryRunResponse,
  OperatorPlannerSnapshotEnqueueRequest,
  OperatorPracticeLocationsResponse,
  OperatorVisitDateEnqueueRequest,
  ScheduledWorkItemResponse,
} from '@quiver/types'
import type { ApiRequester } from './client.js'

export type OperatorBackgroundWorkApi = {
  listOperatorBackgroundWork(): Promise<OperatorBackgroundWorkListResponse>
  listOperatorPracticeLocations(orgSlug: string): Promise<OperatorPracticeLocationsResponse>
  enqueueOperatorPlannerSnapshot(
    body: OperatorPlannerSnapshotEnqueueRequest,
  ): Promise<ScheduledWorkItemResponse | OperatorPlannerSnapshotDryRunResponse>
  enqueueOperatorVisitDates(
    body: OperatorVisitDateEnqueueRequest,
  ): Promise<ScheduledWorkItemResponse>
}

export function createOperatorBackgroundWorkApi(client: ApiRequester): OperatorBackgroundWorkApi {
  return {
    listOperatorBackgroundWork() {
      return client.request<OperatorBackgroundWorkListResponse>(
        'GET',
        '/api/operator/background-work',
      )
    },

    listOperatorPracticeLocations(orgSlug) {
      return client.request<OperatorPracticeLocationsResponse>(
        'GET',
        '/api/operator/background-work/locations',
        { query: { orgSlug } },
      )
    },

    enqueueOperatorPlannerSnapshot(body) {
      return client.request<ScheduledWorkItemResponse>(
        'POST',
        '/api/operator/background-work/vcp-precompute',
        { body },
      )
    },

    enqueueOperatorVisitDates(body) {
      return client.request<ScheduledWorkItemResponse>(
        'POST',
        '/api/operator/background-work/vcp-recompute-visit-dates',
        { body },
      )
    },
  }
}
