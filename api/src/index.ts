import "dotenv/config";
import express from "express";
import cors from "cors";
import helmet from "helmet";
import swaggerUi from "swagger-ui-express";
import YAML from "yamljs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import { config } from "./config.js";
import { logger } from "./logger.js";
import { storage, seedStyles } from "./storage/inMemory.js";
import { apiRateLimiter, authRateLimiter, webhookRateLimiter } from "./middleware/rateLimiter.js";
import { errorHandler, notFoundHandler, AppError } from "./middleware/errorHandler.js";
import { requireAuth, AuthenticatedRequest, generateToken, hashPassword, verifyPassword } from "./middleware/auth.js";
import { auditLog } from "./middleware/auditLog.js";
import { validate } from "./middleware/validation.js";
import { z } from "zod";
import { resolveAndValidateUrl } from "./utils/ssrf.js";
import { checkIdempotency, storeIdempotency, extractIdempotencyKey } from "./utils/idempotency.js";
import { hmacSign, hmacVerify } from "./utils/crypto.js";
import { authRouter } from "./routes/auth.js";
import { recipesRouter } from "./routes/recipes.js";
import { batchesRouter } from "./routes/batches.js";
import { inventoryRouter } from "./routes/inventory.js";
import { profilesRouter } from "./routes/profiles.js";
import { timersRouter } from "./routes/timers.js";
import { stylesRouter } from "./routes/styles.js";
import { organizationsRouter } from "./routes/organizations.js";
import { sharingRouter } from "./routes/sharing.js";
import { webhooksRouter } from "./webhooks/routes.js";
import { webhookQueue } from "./webhooks/queue.js";
import { createNvidiaRouter } from "./routes/nvidia.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();

app.use(helmet());

// CORS: restrict to known origins + file:// for standalone mode
const allowedOrigins = [
  "http://localhost:8080",
  "http://localhost:5173",
  "http://127.0.0.1:8080",
  "http://127.0.0.1:5173",
  "https://brewcraft.github.io",
];
app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true); // non-browser requests
      if (allowedOrigins.includes(origin) || origin.startsWith("file://")) {
        return callback(null, true);
      }
      callback(new Error("Not allowed by CORS"));
    },
    credentials: true,
  })
);
app.use(express.json({ limit: "1mb" }));
app.use(apiRateLimiter);

app.use((req, _res, next) => {
  logger.info({ method: req.method, path: req.path, ip: req.ip }, "Request");
  next();
});

const swaggerDocument = YAML.load(join(__dirname, "../swagger.yaml"));
app.use("/api-docs", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

app.get("/health", (_req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

app.use("/api/auth", authRouter);
app.use("/api/recipes", recipesRouter);
app.use("/api/batches", batchesRouter);
app.use("/api/inventory", inventoryRouter);
app.use("/api/profiles", profilesRouter);
app.use("/api/timers", timersRouter);
app.use("/api/styles", stylesRouter);
app.use("/api/organizations", organizationsRouter);
app.use("/api", sharingRouter);
app.use("/api/webhooks", webhooksRouter);
app.use("/api/nvidia", createNvidiaRouter());

const paginationSchema = z.object({
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
  sortBy: z.string().optional(),
  sortOrder: z.enum(["asc", "desc"]).optional(),
});

app.use(notFoundHandler);
app.use(errorHandler);

seedStyles();

// Start webhook queue processor
webhookQueue.start();
logger.info("Webhook queue processor started");

const server = app.listen(config.PORT, () => {
  logger.info(`Server running on port ${config.PORT}`);
  logger.info(`Swagger UI available at http://localhost:${config.PORT}/api-docs`);
});

process.on("SIGTERM", async () => {
  logger.info("SIGTERM received, shutting down");
  await webhookQueue.shutdown();
  server.close(() => process.exit(0));
});

process.on("SIGINT", async () => {
  logger.info("SIGINT received, shutting down");
  await webhookQueue.shutdown();
  server.close(() => process.exit(0));
});

export { app };
