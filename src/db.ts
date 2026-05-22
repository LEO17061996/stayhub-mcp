import { PrismaClient } from "@prisma/client";

export const prisma = new PrismaClient({
  log: process.env.MCP_DEBUG === "1" ? ["query", "warn", "error"] : ["error"],
});
