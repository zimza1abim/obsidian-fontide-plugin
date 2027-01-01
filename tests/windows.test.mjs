import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load.mjs";

const obsidianStub = `
	export const Platform = { isMobile: false };
	export class SuggestModal {
		constructor() { this.modalEl = globalThis.modalEl; this.resultContainerEl = {}; }
		setPlaceholder() {}
		onOpen() { for (const entry of this.getSuggestions("")) this.renderSuggestion(entry, makeEl()); }
		onClose() {}
	}
	export const makeEl = () => ({
		classes: [],
		addClass(name) { this.classes.push(name); },
		createDiv() { return (globalThis.lastChild = makeEl()); },
	});
`;
const { StyleRuntime } = await loadModule("../src/runtime.ts", { obsidianStub });
const { FontPickerModal } = await loadModule("../src/picker.ts", { obsidianStub });
const { normalizeSettings } = await loadModule("../src/settings.ts");
const { classifyFont } = await loadModule("../src/catalog.ts");

class FakeFace {
	constructor(family) { this.family = family; }
	async load() { return this; }
}
class FakeSheet {
	text = "";
	replaceSync(text) { this.text = text; }
}

function fakeWindow() {
	const observers = [];
	const win = {
		closed: false,
		FontFace: FakeFace,
		CSSStyleSheet: FakeSheet,
		observers,
		IntersectionObserver: class {
			targets = new Set();
			constructor(callback) { this.callback = callback; observers.push(this); }
			observe(el) { this.targets.add(el); }
			unobserve(el) { this.targets.delete(el); }
			disconnect() { this.targets.clear(); }
			show(el) { this.callback([{ target: el, isIntersecting: true }], this); }
		},
	};
	return { head: {}, fonts: new Set(), adoptedStyleSheets: [], defaultView: win };
}

function makeRuntime(settingsDocument) {
	globalThis.document = fakeWindow();
	globalThis.FontFace = FakeFace;
	const app = {
		vault: { adapter: { exists: async () => true, getResourcePath: (path) => `app://${path}` } },
		workspace: { iterateAllLeaves() {} },
	};
	return new StyleRuntime(app, settingsDocument);
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const config = normalizeSettings({ fontPath: "fonts/a.ttf" });

test("a settings window opened later gets the font and the rules", async () => {
	let settingsDoc;
	const runtime = makeRuntime(() => settingsDoc);
	await runtime.apply(config);
	settingsDoc = fakeWindow();
	runtime.sync();
	await settle();
	assert.equal(settingsDoc.fonts.size, 1);
	assert.match(settingsDoc.adoptedStyleSheets[0].text, /FontidePrimary/);
});

test("changing the font with the settings window open updates it, and a closed one is skipped", async () => {
	const settingsDoc = fakeWindow();
	const runtime = makeRuntime(() => settingsDoc);
	await runtime.apply(config);
	await runtime.apply(config);
	assert.equal(settingsDoc.fonts.size, 1);

	settingsDoc.defaultView = null;
	runtime.sync();
	await runtime.apply(config);
	assert.equal(document.fonts.size, 1);
});

test("the picker previews a font when its row comes into view, from the first open", () => {
	const doc = fakeWindow();
	globalThis.modalEl = { ownerDocument: doc };
	const modal = new FontPickerModal({}, ["fonts/a.ttf", "fonts/b.ttf"].map(classifyFont), "", "", (path) => path, () => {});
	modal.onOpen();
	const [observer] = doc.defaultView.observers;
	assert.equal(observer.targets.size, 2);
	assert.equal(doc.fonts.size, 0);

	observer.show([...observer.targets][0]);
	assert.equal(doc.fonts.size, 1);
	assert.match(doc.adoptedStyleSheets[0].text, /FontidePeek1/);

	modal.onClose();
	assert.equal(doc.fonts.size, 0);
	assert.equal(doc.adoptedStyleSheets.length, 0);
});
