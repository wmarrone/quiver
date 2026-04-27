import 'reflect-metadata'
import { DataSource } from 'typeorm'
import {
  AuditLog,
  AuthDomain,
  ExpressSession,
  Location,
  Org,
  OrgRelationship,
  User,
  UserLocation,
} from '../entities'
import { InitialSchema1745644800000 } from '../migrations/1745644800000-InitialSchema'
import { AddExpressSession1745644800001 } from '../migrations/1745644800001-AddExpressSession'
import { AuthDomainSync1745644800002 } from '../migrations/1745644800002-AuthDomainSync'
import { UserLocation1745644800003 } from '../migrations/1745644800003-UserLocation'
import { AuditLogContextColumns1745644800004 } from '../migrations/1745644800004-AuditLogContextColumns'

export const AppDataSource = new DataSource({
  type: 'mysql',
  host: process.env.DB_HOST ?? '127.0.0.1',
  port: parseInt(process.env.DB_PORT ?? '3306', 10),
  username: process.env.DB_USER ?? '',
  password: process.env.DB_PASSWORD ?? '',
  database: process.env.DB_NAME ?? 'quiver_dev',
  charset: 'utf8mb4',
  timezone: 'Z',
  synchronize: false,
  logging: process.env.NODE_ENV === 'development',
  entities: [
    Org,
    OrgRelationship,
    AuthDomain,
    User,
    UserLocation,
    Location,
    AuditLog,
    ExpressSession,
  ],
  migrations: [
    InitialSchema1745644800000,
    AddExpressSession1745644800001,
    AuthDomainSync1745644800002,
    UserLocation1745644800003,
    AuditLogContextColumns1745644800004,
  ],
  subscribers: [],
  migrationsTableName: 'typeorm_migrations',
})
