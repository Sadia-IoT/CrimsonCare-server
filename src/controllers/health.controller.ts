import type { Request, Response } from "express";
import { isBetterAuthInitialized } from "../auth/better-auth";
import { databaseStatus } from "../config/database";

export function getHealth(_request: Request, response: Response): void {
  response.status(200).json({
    status: "ok",
    service: "crimsoncare-server",
    database: databaseStatus(),
    timestamp: new Date().toISOString(),
  });
}

export function getReadiness(_request: Request, response: Response): void {
  const database = databaseStatus();
  const betterAuth = isBetterAuthInitialized();
  const ready = database === "connected" && betterAuth;

  response.status(ready ? 200 : 503).json({
    status: ready ? "ready" : "unavailable",
    service: "crimsoncare-server",
    database,
    betterAuth: betterAuth ? "ready" : "unavailable",
    timestamp: new Date().toISOString(),
  });
}
