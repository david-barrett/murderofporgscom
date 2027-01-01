import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// Vitest uses this file instead of vite.config.ts. It leaves out the Cloudflare
// plugin, which rejects the settings Vitest adds to the Worker environment.
export default defineConfig({
	resolve: {
		alias: {
			"#velite": path.resolve(rootDir, ".velite"),
		},
	},
	test: {
		environment: "node",
		include: ["src/**/*.test.ts"],
	},
});
