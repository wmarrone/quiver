import { Router } from "express";
import { AppDataSource } from "../db/data-source";

const router = Router();

router.get("/health", async (_req, res) => {
  let dbStatus: "up" | "down" = "down";

  try {
    if (!AppDataSource.isInitialized) {
      await AppDataSource.initialize();
    }
    await AppDataSource.query("SELECT 1");
    dbStatus = "up";
  } catch {
    dbStatus = "down";
  }

  res.json({ status: "ok", db: dbStatus });
});

export default router;
