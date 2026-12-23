import { app } from "./app";
import { connectDatabase } from "./config/database";
import { env } from "./config/env";

async function startServer(): Promise<void> {
  await connectDatabase();

  app.listen(env.port, () => {
    console.log(`CrimsonCare server listening on http://localhost:${env.port}`);
  });
}

void startServer();
