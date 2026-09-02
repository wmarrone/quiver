import { createAcquisitionSellerApi } from '@quiver/api-client'

/** Empty in local dev (Vite proxies `/acq`); set to API origin in deployed builds. */
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? ''

export const sellerApi = createAcquisitionSellerApi({ baseUrl: apiBaseUrl })
