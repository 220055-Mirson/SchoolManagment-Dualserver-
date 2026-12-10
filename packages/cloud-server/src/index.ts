import express from "express";
import { createSyncRouter } from "./modules/sync";
import { SYSTEM_NAME, createAuthRouter, createPool, requireEnv } from "@school/shared";
import { createGradesRouter } from "./modules/grades";


const pool = createPool(requireEnv("CLOUD_DATABASE_URL"));
const jwtSecret = requireEnv("JWT_SECRET");

const app = express();
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "cloud-server", system: SYSTEM_NAME });
});

app.use("/auth", createAuthRouter({ pool, jwtSecret, allowedRoles: ["admin", "teacher", "student"] }));

app.use("/sync", createSyncRouter(pool, requireEnv("SYNC_API_KEY")));

app.use("/academic", createGradesRouter(pool, jwtSecret));

const port = Number(process.env.CLOUD_SERVER_PORT ?? 4001);
app.listen(port, () => console.log(`Cloud server a correr na porta ${port}`));