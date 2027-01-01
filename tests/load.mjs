import { build } from "esbuild";
import { fileURLToPath } from "node:url";

/** `obsidianStub` is module source standing in for the app-provided "obsidian" package. */
export async function loadModule(relativePath, { obsidianStub } = {}) {
	const entry = fileURLToPath(new URL(relativePath, import.meta.url));
	const stubPlugin = {
		name: "obsidian-stub",
		setup(ctx) {
			ctx.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "stub" }));
			ctx.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: obsidianStub }));
		},
	};
	const result = await build({
		entryPoints: [entry],
		bundle: true,
		write: false,
		format: "esm",
		platform: "node",
		logLevel: "silent",
		plugins: obsidianStub ? [stubPlugin] : [],
	});
	const code = Buffer.from(result.outputFiles[0].text).toString("base64");
	return import("data:text/javascript;base64," + code);
}
