import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load.mjs";

const { sliderFill, statusLine } = await loadModule("../src/uiModel.ts");
const { normalizeSettings } = await loadModule("../src/settings.ts");
const { translate } = await loadModule("../src/i18n.ts");

test("sliderFill maps the range to a clamped, rounded percentage", () => {
	assert.equal(sliderFill(10, 10, 48), 0);
	assert.equal(sliderFill(48, 10, 48), 100);
	assert.equal(sliderFill(29, 10, 48), 50);
	assert.equal(sliderFill(5, 10, 48), 0);
	assert.equal(sliderFill(99, 10, 48), 100);
	assert.equal(sliderFill(NaN, 10, 48), 0);
	assert.equal(sliderFill(20, 10, 10), 0);
});

test("statusLine reflects enabled state, selection and live sizes", () => {
	const ko = (key, params) => translate("ko", key, params);
	const en = (key, params) => translate("en", key, params);
	const active = normalizeSettings({ fontPath: "fonts/Noto.otf", noteSize: 21, weight: 400 });
	assert.equal(statusLine(active, ko), "적용 중 · 본문 21px · 400");
	assert.equal(statusLine(active, en), "Active · body 21px · 400");

	const resized = normalizeSettings({
		...active,
		sizes: { ...active.sizes, body: 27 },
		weights: { ...active.weights, base: 600 },
	});
	assert.equal(statusLine(resized, ko), "적용 중 · 본문 27px · 600");

	const off = normalizeSettings({ ...active, enabled: false });
	assert.equal(statusLine(off, ko), "꺼짐 · 기본 글꼴 사용 중");
	assert.equal(statusLine(off, en), "Off · using the default font");

	const empty = normalizeSettings({ fontPath: "" });
	assert.equal(statusLine(empty, ko), "폰트 없음 · 기본 글꼴 사용 중");
	assert.equal(statusLine(empty, en), "No font · using the default font");
});
