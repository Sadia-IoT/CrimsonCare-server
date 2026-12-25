import mongoose from "mongoose";
import { env } from "./env";

export async function connectDatabase(): Promise<void> {
  if (!env.mongoUri) {
    console.warn("MONGODB_URI is not set; starting without a database connection.");
    return;
  }

  await mongoose.connect(env.mongoUri, { dbName: env.mongoDbName });
  console.log("MongoDB connected");
}

export function databaseStatus(): "connected" | "disconnected" {
  return mongoose.connection.readyState === 1 ? "connected" : "disconnected";
}

export function isDatabaseConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
