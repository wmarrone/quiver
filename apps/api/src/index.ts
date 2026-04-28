import 'dotenv/config'
import 'reflect-metadata'
import type { Server } from 'node:http'
import { bootstrapWithDefaultDataSource } from './app'
import { AppDataSource } from './db/data-source'

const port = parseInt(process.env.PORT ?? '3000', 10)

let server: Server | undefined
let shuttingDown = false

function shutdown(signal: string) {
  if (shuttingDown) return
  shuttingDown = true
  console.log(`Received ${signal}, closing server and database…`)

  const closeHttp = new Promise<void>((resolve, reject) => {
    if (server == null) {
      resolve()
      return
    }
    server.close((err) => (err != null ? reject(err) : resolve()))
  })

  const closeDb = AppDataSource.isInitialized ? AppDataSource.destroy() : Promise.resolve()

  void Promise.all([closeHttp, closeDb])
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Shutdown error', err)
      process.exit(1)
    })
}

void bootstrapWithDefaultDataSource()
  .then(({ app }) => {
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
