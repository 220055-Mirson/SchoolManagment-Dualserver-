import { createPool, requireEnv, seedAdmin } from "@school/shared";

const pool = createPool(requireEnv("CLOUD_DATABASE_URL"));
const created = await seedAdmin(pool, {
  email: requireEnv("ADMIN_EMAIL"),
  password: requireEnv("ADMIN_PASSWORD"),
  fullName: "Administrador",
  fromSync: true,
});
console.log(created ? "Administrador criado." : "O administrador já existe.");
await pool.end();