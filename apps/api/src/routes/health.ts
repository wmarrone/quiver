import { Router } from 'express'
import { AppDataSource } from '../db/data-source'

const router = Router()

async function healthPayload(): Promise<{ status: 'ok'; db: 'up' | 'down' }> {
  let dbStatus: 'up' | 'down' = 'down'

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize()
    }
    await AppDataSource.query('SELECT 1')
    dbStatus = 'up'
  } catch {
    dbStatus = 'down'
  }

  return { status: 'ok', db: dbStatus }
}

router.get('/health', async (_req, res) => {
  res.json(await healthPayload())
})

/** Post-deploy smoke alias (same payload as `/health`). */
router.get('/healthz', async (_req, res) => {
  res.json(await healthPayload())
})

export default router
