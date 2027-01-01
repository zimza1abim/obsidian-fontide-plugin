import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load.mjs";

const { defaultSettings, normalizeSettings, addRecent, weightOptions, SIZE_LIMITS } = await loadModule(
	"../src/settings.ts"
);

test("empty or garbage input yields complete defaults", () => {
	for (const input of [undefined, null, "", 42, [], "broken"]) {
		const s = normalizeSettings(input);
		assert.deepEqual(s, defaultSettings());
	}
	assert.equal(normalizeSettings(null).schema, 2);
	assert.equal(normalizeSettings(null).enabled, true);
	assert.equal(normalizeSettings(null).language, "en");
});

test("previous flat Fontide settings migrate without losing any key", () => {
	const legacy = {
		language: "ko",
		fontFolder: "/assets/fonts/",
		fontPath: "assets/fonts/Maru.ttf",
		noteSize: 23,
		titleSize: 39,
		menuSize: 18,
		weight: 500,
		boldWeight: 800,
		syntheticBold: false,
		syntheticItalic: false,
	};
	const s = normalizeSettings(legacy);
	assert.equal(s.language, "ko");
	assert.equal(s.fontFolder, "assets/fonts");
	assert.equal(s.fontPath, "assets/fonts/Maru.ttf");
	assert.deepEqual(s.sizes, { body: 23, title: 39, menu: 18 });
	assert.deepEqual(s.weights, { base: 500, bold: 800 });
	assert.deepEqual(s.synthesis, { bold: false, italic: false });
	assert.equal(s.enabled, true);
	assert.deepEqual(s.recents, []);
});

test("nested values win over legacy keys and normalization is idempotent", () => {
	const s = normalizeSettings({
		noteSize: 12,
		sizes: { body: 21, title: 33, menu: 15 },
		weight: 300,
		weights: { base: 600, bold: 900 },
		syntheticBold: false,
		synthesis: { bold: true, italic: false },
		enabled: false,
		recents: ["a.ttf", "b.ttf", "a.ttf"],
	});
	assert.deepEqual(s.sizes, { body: 21, title: 33, menu: 15 });
	assert.deepEqual(s.weights, { base: 600, bold: 900 });
	assert.deepEqual(s.synthesis, { bold: true, italic: false });
	assert.equal(s.enabled, false);
	assert.deepEqual(s.recents, ["a.ttf", "b.ttf"]);
	assert.deepEqual(normalizeSettings(s), s);
});

test("sizes and weights are clamped, rounded and never accept NaN", () => {
	const s = normalizeSettings({
		sizes: { body: NaN, title: 999, menu: -5 },
		weights: { base: 2000, bold: "not a number" },
	});
	assert.equal(s.sizes.body, defaultSettings().sizes.body);
	assert.equal(s.sizes.title, SIZE_LIMITS.title.max);
	assert.equal(s.sizes.menu, SIZE_LIMITS.menu.min);
	assert.equal(s.weights.base, 900);
	assert.equal(s.weights.bold, 700);
	assert.equal(normalizeSettings({ noteSize: 20.6 }).sizes.body, 21);
});

test("language falls back to English for unsupported values", () => {
	assert.equal(normalizeSettings({ language: "en" }).language, "en");
	assert.equal(normalizeSettings({ language: "ko" }).language, "ko");
	assert.equal(normalizeSettings({ language: "fr" }).language, "en");
});

test("recent fonts are deduplicated, capped and newest first", () => {
	let recents = [];
	for (const name of ["a.ttf", "b.ttf", "c.ttf", "d.ttf", "e.ttf", "f.ttf"]) {
		recents = addRecent(recents, name);
	}
	assert.deepEqual(recents, ["f.ttf", "e.ttf", "d.ttf", "c.ttf", "b.ttf"]);
	assert.deepEqual(addRecent(recents, "c.ttf"), ["c.ttf", "f.ttf", "e.ttf", "d.ttf", "b.ttf"]);
	assert.deepEqual(addRecent(recents, ""), recents);
});

test("weight options cover the full 100 to 900 scale", () => {
	assert.deepEqual(weightOptions(), [100, 200, 300, 400, 500, 600, 700, 800, 900]);
});
