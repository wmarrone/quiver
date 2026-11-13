import type { ApiRequester } from './client.js'

export type AttestationReviewsApi = {
  resolve(
    slug: string,
    status: 'verified' | 'not_verified',
  ): Promise<{ slug: string; status: string }>
}

export function createAttestationReviewsApi(client: ApiRequester): AttestationReviewsApi {
  return {
    resolve: (slug, status) =>
      client.request('POST', `/api/attestation-reviews/${slug}/resolution`, { body: { status } }),
  }
}
