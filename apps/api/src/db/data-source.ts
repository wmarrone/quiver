import "reflect-metadata";
import { DataSource } from "typeorm";

export const AppDataSource = new DataSource({
  type: "mysql",
  host: process.env.DB_HOST ?? "127.0.0.1",
  port: parseInt(process.env.DB_PORT ?? "3306", 10),
  username: process.env.DB_USER ?? "",
  password: process.env.DB_PASSWORD ?? "",
  database: process.env.DB_NAME ?? "quiver_dev",
  charset: "utf8mb4",
  timezone: "Z",
  synchronize: false,
  logging: process.env.NODE_ENV === "development",
  entities: [],
  migrations: [],
  subscribers: [],
});
