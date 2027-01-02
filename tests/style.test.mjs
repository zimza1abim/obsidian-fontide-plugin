import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadModule } from "./load.mjs";

const { headingScale, synthesisValue, typographyTokens, buildStylesheet, FONT_STACK, FONT_FAMILY } =
	await loadModule("../src/style.ts");
const { normalizeSettings } = await loadModule("../src/settings.ts");

test("heading scale descends geometrically from title to body and never drops below body", () => {
	const sizes = headingScale(20, 30);
	assert.equal(sizes.h1, 30);
	assert.equal(sizes.h6, 20);
	const values = [sizes.h1, sizes.h2, sizes.h3, sizes.h4, sizes.h5, sizes.h6];
	for (let i = 1; i < values.length; i++) {
		assert.ok(values[i] <= values[i - 1], `h${i + 1} must not exceed h${i}`);
	}
	const raw = [30 * Math.pow(20 / 30, 0 / 5), 30 * Math.pow(20 / 30, 1 / 5), 30 * Math.pow(20 / 30, 2 / 5)];
	assert.ok(Math.abs(sizes.h2 - Math.round(raw[1])) <= 1);
	assert.ok(Math.abs(sizes.h3 - Math.round(raw[2])) <= 1);
});

test("body larger than title keeps every heading at least body size", () => {
	const sizes = headingScale(28, 24);
	for (const value of Object.values(sizes)) assert.equal(value, 28);
});

test("synthesis value reflects both toggles independently", () => {
	const base = normalizeSettings(null);
	assert.equal(synthesisValue(base), "weight style");
	assert.equal(synthesisValue({ ...base, synthesis: { bold: true, italic: false } }), "weight");
	assert.equal(synthesisValue({ ...base, synthesis: { bold: false, italic: true } }), "style");
	assert.equal(synthesisValue({ ...base, synthesis: { bold: false, italic: false } }), "none");
});

test("typography tokens carry all role variables and size groups", () => {
	const tokens = typographyTokens({
		noteSize: 23,
		titleSize: 39,
		menuSize: 18,
		weight: 500,
		boldWeight: 800,
	});
	assert.equal(tokens["--font-text-size"], "23px");
	assert.equal(tokens["--inline-title-size"], "39px");
	assert.equal(tokens["--h1-size"], "39px");
	assert.equal(tokens["--h6-size"], "23px");
	assert.equal(tokens["--nav-item-size"], "18px");
	assert.equal(tokens["--font-ui-small"], "18px");
	assert.equal(tokens["--font-ui-smaller"], "16px");
	assert.equal(tokens["--font-ui-large"], "20px");
	assert.equal(tokens["--font-normal"], "500");
	assert.equal(tokens["--font-bold"], "800");
	for (const role of ["interface", "text", "monospace"]) {
		assert.equal(tokens[`--font-${role}-override`], FONT_STACK);
		assert.equal(tokens[`--font-${role}`], FONT_STACK);
	}
});

test("stylesheet maps every role to the single family with emoji fallback last", () => {
	const css = buildStylesheet(null);
	assert.match(css, new RegExp(`--font-interface-override: "${FONT_FAMILY}", "Apple Color Emoji"`));
	assert.match(css, /--font-monospace-override: "FontidePrimary", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif/);
	assert.match(css, /font-synthesis: weight style !important/);
	assert.match(css, /font-variant-emoji: normal !important/);
	assert.match(css, /font-family: "FontidePrimary"[^\n]*!important/);
});

test("stylesheet uses variables for sizes and varies with settings", () => {
	const css = buildStylesheet({
		sizes: { body: 24, title: 40, menu: 17 },
		weights: { base: 500, bold: 800 },
		synthesis: { bold: false, italic: true },
	});
	assert.match(css, /--font-text-size: 24px !important/);
	assert.match(css, /--inline-title-size: 40px !important/);
	assert.match(css, /--h1-size: 40px !important/);
	assert.match(css, /--h6-size: 24px !important/);
	assert.match(css, /--font-ui-small: 17px !important/);
	assert.match(css, /font-size: var\(--font-text-size\) !important/);
	assert.match(css, /font-size: var\(--h1-size\) !important/);
	assert.match(css, /font-weight: var\(--font-bold\) !important/);
	assert.match(css, /font-synthesis: style !important/);
	assert.doesNotMatch(css, /font-synthesis: weight/);
});

test("stylesheet never embeds font bytes or data URLs", () => {
	const css = buildStylesheet({ fontPath: "fonts/a.ttf" });
	assert.doesNotMatch(css, /base64/);
	assert.doesNotMatch(css, /data:/);
	assert.doesNotMatch(css, /@font-face/);
	assert.doesNotMatch(css, /fonts\/a\.ttf/);
});

test("malformed settings cannot inject selectors or values into the CSS", () => {
	const css = buildStylesheet({
		sizes: { body: "20px; } body { display: none", title: NaN, menu: -1 },
		weights: { base: "400; color: red", bold: {} },
	});
	assert.doesNotMatch(css, /display: none/);
	assert.doesNotMatch(css, /color: red/);
	assert.match(css, /--font-text-size: 20px !important/);
	assert.match(css, /--font-normal: 400 !important/);
});

test("the global family leaves font picker names alone so they can show their own font", () => {
	const css = buildStylesheet(null);
	const rule = css.split("}").find((block) => block.includes("body :not(svg)"));
	assert.match(rule, /:not\(\.fontide-picker-name\) \{/);
});

test("default spacing leaves Obsidian's values alone, and changed spacing is written", () => {
	assert.doesNotMatch(buildStylesheet(null), /letter-spacing|--line-height-normal/);
	const css = buildStylesheet({ spacing: { line: 180, letter: -3 } });
	assert.match(css, /--line-height-normal: 1\.8 !important/);
	assert.match(css, /letter-spacing: -0\.03em !important/);
});

test("styles.css avoids what the community directory review warns about", () => {
	const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
	assert.doesNotMatch(css, /:has\(/);
	assert.doesNotMatch(css, /!important/);
});
