import 'dotenv/config'
import 'reflect-metadata'
import type { Server } from 'node:http'
import { bootstrapWithDefaultDataSource } from './app'
import { AppDataSource } from './db/data-source'
import { interruptInFlightIngests, stopAcceptingNewIngest } from './services/cdr/ingestRunRegistry'
import { getApiIngestLeaseHolder, releaseAllLeasesForHolder } from './services/cdr/orgIngestLease'
import { interruptStaleRunningIngests } from './services/cdr/staleIngestRuns'

const port = parseInt(process.env.PORT ?? '3000', 10)

let server: Server | undefined
let shuttingDown = false

function shutdown(signal: string) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`Received ${signal}, closing server and database…`)

  stopAcceptingNewIngest()

  const closeHttp = new Promise<void>((resolve, reject) => {
    if (server == null) {
      resolve()
      return
    }
    server.close((err) => (err != null ? reject(err) : resolve()))
  })

  void (async () => {
    try {
      await closeHttp
      if (AppDataSource.isInitialized) {
        const marked = await interruptInFlightIngests(AppDataSource)
        if (marked > 0) {
          console.log(`Marked ${marked} in-flight ingest run(s) interrupted`)
        }
        const { reclaimRunningNoahEsEvents } = await import('./services/noahEs/noahEsEventDrain.js')
        await reclaimRunningNoahEsEvents(AppDataSource, getApiIngestLeaseHolder())
        await releaseAllLeasesForHolder(AppDataSource, getApiIngestLeaseHolder())
        await AppDataSource.destroy()
      }
      process.exit(0)
    } catch (err) {
      console.error('Shutdown error', err)
      process.exit(1)
    }
  })()
}

void bootstrapWithDefaultDataSource()
  .then(async ({ app }) => {
    if (AppDataSource.isInitialized) {
      const stale = await interruptStaleRunningIngests(AppDataSource)
      if (stale > 0) {
        console.log(`Marked ${stale} stale running ingest run(s) interrupted`)
      }
    }
    server = app.listen(port, () => {
      console.log(`API listening on http://localhost:${port}`)
    })
    process.on('SIGINT', () => shutdown('SIGINT'))
    process.on('SIGTERM', () => shutdown('SIGTERM'))
  })
  .catch((err) => {
    console.error('Failed to start API', err)
    process.exit(1)
  })
