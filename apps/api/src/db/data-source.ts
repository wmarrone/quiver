import 'dotenv/config'
import 'reflect-metadata'
import { DataSource } from 'typeorm'
import {
  AppDefault,
  AuditLog,
  AuthDomain,
  ExpressSession,
  FeatureDefault,
  Location,
  Org,
  OrgAppOverride,
  OrgFeatureOverride,
  OrgRelationship,
  User,
  UserLocation,
} from '../entities'
import { InitialSchema1745644800000 } from '../migrations/1745644800000-InitialSchema'
import { BootstrapArrowAudiology1745644800001 } from '../migrations/1745644800001-BootstrapArrowAudiology'
import { PracticeOwnershipAndHipaa1745644800002 } from '../migrations/1745644800002-PracticeOwnershipAndHipaa'
import { UserIsProvider1745644800003 } from '../migrations/1745644800003-UserIsProvider'
import { FeatureAccessTables1745644800004 } from '../migrations/1745644800004-FeatureAccessTables'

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
    AppDefault,
    FeatureDefault,
    OrgAppOverride,
    OrgFeatureOverride,
    AuthDomain,
    User,
    UserLocation,
    Location,
    AuditLog,
    ExpressSession,
  ],
  migrations: [
    InitialSchema1745644800000,
    BootstrapArrowAudiology1745644800001,
    PracticeOwnershipAndHipaa1745644800002,
    UserIsProvider1745644800003,
    FeatureAccessTables1745644800004,
  ],
  subscribers: [],
  migrationsTableName: 'typeorm_migrations',
})
