import "dotenv/config";
import "reflect-metadata";
import { bootstrapWithDefaultDataSource } from "./app";

const port = parseInt(process.env.PORT ?? "3000", 10);

void bootstrapWithDefaultDataSource()
  .then(({ app }) => {
    app.listen(port, () => {
      console.log(`API listening on http://localhost:${port}`);
    });
  })
  .catch((err) => {
    console.error("Failed to start API", err);
    process.exit(1);
  });
