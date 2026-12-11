import type { Role } from "./auth";

export const canWriteAcademic = (role?: Role) => role === "admin" || role === "secretary";