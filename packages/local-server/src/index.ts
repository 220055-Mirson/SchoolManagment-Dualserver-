import express from "express";
import { SYSTEM_NAME, createAuthRouter, createPool, requireEnv } from "@school/shared";
import { createUsersRouter } from "./modules/users";
import { createAcademicRouter } from "./modules/academic";
import { createReportsRouter } from "./modules/reports";
import { createFinanceRouter } from "./modules/finance";

const pool = createPool(requireEnv("LOCAL_DATABASE_URL"));
const jwtSecret = requireEnv("JWT_SECRET");

const app = express();
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ status: "ok", service: "local-server", system: SYSTEM_NAME });
});

app.use("/reports", createReportsRouter(pool, jwtSecret));

app.use("/auth", createAuthRouter({ pool, jwtSecret, allowedRoles: ["admin", "secretary", "finance"] }));

app.use("/users", createUsersRouter(pool, jwtSecret));

app.use("/academic", createAcademicRouter(pool, jwtSecret));

app.use("/finance", createFinanceRouter(pool, jwtSecret));

const port = Number(process.env.LOCAL_SERVER_PORT ?? 4000);
app.listen(port, () => console.log(`Local server a correr na porta ${port}`));