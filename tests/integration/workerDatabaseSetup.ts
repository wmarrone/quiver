import { assignWorkerDatabase } from './workerDatabase'

// First setup file. Sets DB_NAME before setup.ts imports AppDataSource.
assignWorkerDatabase(process.env)
