import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load.mjs";

const { messages, translate } = await loadModule("../src/i18n.ts");

test("English and Korean message tables have the same keys", () => {
	const enKeys = Object.keys(messages.en).sort();
	const koKeys = Object.keys(messages.ko).sort();
	assert.ok(enKeys.length > 40);
	assert.deepEqual(koKeys, enKeys);
});

test("no message is empty and placeholders match across languages", () => {
	const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
	for (const key of Object.keys(messages.en)) {
		assert.ok(messages.en[key].trim().length > 0, `empty en.${key}`);
		assert.ok(messages.ko[key].trim().length > 0, `empty ko.${key}`);
		assert.deepEqual(placeholders(messages.ko[key]), placeholders(messages.en[key]), `placeholders differ for ${key}`);
	}
});

test("translate substitutes parameters and leaves unknown keys untouched", () => {
	assert.equal(translate("en", "reloaded"), "Font reloaded.");
	assert.equal(translate("ko", "imported", { name: "Maru.ttf" }), "Maru.ttf 파일을 가져왔습니다.");
	assert.equal(
		translate("en", "folderDescription", { configDir: ".obsidian" }),
		"Subfolders are included. fonts and .obsidian/fonts are always searched too."
	);
	assert.equal(translate("en", "importFailed", {}).includes("{detail}"), true);
	assert.equal(translate("ko", "statusActive", { size: "21", weight: "400" }), "적용 중 · 본문 21px · 400");
	assert.equal(translate("en", "credit", { version: "1.0.0" }), "Fontide 1.0.0 · by zimza1abim");
});

test("every settings page string exists in both languages", () => {
	const uiKeys = [
		"actionChange",
		"actionReload",
		"actionClear",
		"actionsLabel",
		"statusActive",
		"statusOff",
		"statusNoFont",
		"previewKicker",
		"sampleHeadline",
		"sampleText",
		"sampleBold",
		"sampleItalic",
		"sampleCode",
		"sampleQuote",
		"labelBody",
		"labelTitle",
		"labelMenu",
		"recentFonts",
		"styleHeading",
		"baseWeight",
		"boldWeight",
		"syntheticBold",
		"syntheticItalic",
		"filesHeading",
		"folder",
		"folderPlaceholder",
		"importPick",
		"importButton",
		"enabled",
		"miscHeading",
		"language",
		"reset",
		"resetButton",
		"credit",
	];
	for (const key of uiKeys) {
		assert.ok(messages.en[key], `missing en.${key}`);
		assert.ok(messages.ko[key], `missing ko.${key}`);
	}
});
