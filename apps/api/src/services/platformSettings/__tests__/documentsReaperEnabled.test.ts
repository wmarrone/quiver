import { afterEach, describe, expect, it } from 'vitest'
import { PlatformSettingsService } from '../PlatformSettingsService'

function service(findOne: () => Promise<unknown>): PlatformSettingsService {
  return new PlatformSettingsService({
    getRepository: () => ({ findOne }),
  } as never)
}

describe('document reaper pause', () => {
  const previous = process.env.DOCUMENTS_REAPER_ENABLED

  afterEach(() => {
    if (previous === undefined) delete process.env.DOCUMENTS_REAPER_ENABLED
    else process.env.DOCUMENTS_REAPER_ENABLED = previous
  })

  it('QVR-167 honors DOCUMENTS_REAPER_ENABLED over a stored true', async () => {
    process.env.DOCUMENTS_REAPER_ENABLED = 'false'
    const enabled = await service(async () => ({ valueJson: true })).getDocumentsReaperEnabled()
    expect(enabled).toBe(false)
  })

  it('QVR-167 does not run when the settings read throws', async () => {
    delete process.env.DOCUMENTS_REAPER_ENABLED
    const enabled = await service(async () => {
      throw new Error('db down')
    }).getDocumentsReaperEnabled()
    expect(enabled).toBe(false)
  })
})
