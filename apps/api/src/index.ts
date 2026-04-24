import "dotenv/config";
import "reflect-metadata";
import express from "express";
import healthRouter from "./routes/health";

const app = express();
const port = parseInt(process.env.PORT ?? "3000", 10);

app.use(express.json());
app.use(healthRouter);

app.listen(port, () => {
  console.log(`API listening on http://localhost:${port}`);
});
