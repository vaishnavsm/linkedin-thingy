import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { config as loadEnv } from "dotenv";
import { defineConfig } from "prisma/config";

const configDir = fileURLToPath(new URL(".", import.meta.url));

loadEnv({ path: resolve(configDir, ".env") });
loadEnv({ path: resolve(configDir, ".env.local"), override: true });

export default defineConfig({
	schema: "prisma/schema.prisma",
	migrations: {
		path: "prisma/migrations",
	},
	datasource: {
		url: process.env.DATABASE_URL,
	},
});
