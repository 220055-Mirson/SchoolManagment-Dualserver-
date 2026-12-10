import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runMigrations } from "@school/shared/src/migrate";

const envPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.env");
console.log("A ler .env em:", envPath, "| existe:", fs.existsSync(envPath));
dotenv.config({ path: envPath });

const url = process.env.LOCAL_DATABASE_URL;
if (!url) throw new Error("LOCAL_DATABASE_URL em falta no .env");

await runMigrations(url, { includeLocal: true });