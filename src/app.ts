import express from "express";
import cors from "cors";
import helmet from "helmet";
import { env } from "./config/env";
import { healthRouter } from "./routes/health.routes";
import { usersRouter } from "./routes/users.routes";
import { donationRequestsRouter } from "./routes/donation-requests.routes";
import { fundingRouter } from "./routes/funding.routes";
import { dashboardRouter } from "./routes/dashboard.routes";
import { locationsRouter } from "./routes/locations.routes";
import { chatbotRouter } from "./routes/chatbot.routes";
import { uploadsRouter } from "./routes/uploads.routes";
import { contactRouter } from "./routes/contact.routes";
import { errorHandler, notFound } from "./middlewares/error.middleware";
import { createBetterAuth, markBetterAuthInitialized } from "./auth/better-auth";

export const app = express();
app.set("trust proxy", 1);
let betterAuthHandler: ((request: express.Request, response: express.Response) => unknown) | null = null;

export async function initializeBetterAuth(): Promise<void> {
  const auth = await createBetterAuth();
  const { toNodeHandler } = await import("better-auth/node");
  betterAuthHandler = toNodeHandler(auth);
  markBetterAuthInitialized(auth);
}

app.use(helmet());
app.use(
  cors({
    origin: env.clientOrigin,
    credentials: true,
  }),
);

// Better Auth must receive the untouched request stream before JSON body parsing.
app.all(`${env.betterAuthBasePath}/{*splat}`, (request, response) => {
  if (!betterAuthHandler) {
    response.status(503).json({
      success: false,
      message: "Better Auth is not configured.",
    });
    return;
  }
  void betterAuthHandler(request, response);
});

app.use("/api/uploads", express.json({ limit: "8mb" }), uploadsRouter);
app.use(express.json({ limit: "1mb" }));

app.use("/api", healthRouter);
app.use("/api/locations", locationsRouter);
app.use("/api/chatbot", chatbotRouter);
app.use("/api/contact", contactRouter);
app.use("/api", usersRouter);
app.use("/api/donation-requests", donationRequestsRouter);
app.use("/api/fundings", fundingRouter);
app.use("/api/dashboard", dashboardRouter);

app.use(notFound);
app.use(errorHandler);
