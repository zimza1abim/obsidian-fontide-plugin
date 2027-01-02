import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load.mjs";

const obsidianStub = `
	export const Platform = { isMobile: false };
	export class SuggestModal {
		constructor() {
			this.modalEl = globalThis.modalEl;
			this.resultContainerEl = {};
			this.scope = { register() {} };
		}
		setPlaceholder() {}
		setInstructions() {}
		onOpen() {
			this.drawn = this.getSuggestions("").map((entry) => {
				const el = makeEl();
				this.renderSuggestion(entry, el);
				return { entry, el };
			});
		}
		onClose() {}
	}
	export const setIcon = () => {};
	export const makeEl = (options = {}) => ({
		text: options.text,
		classes: new Set(options.cls ? [options.cls] : []),
		attrs: {},
		children: [],
		handlers: {},
		addClass(name) { this.classes.add(name); },
		removeClass(name) { this.classes.delete(name); },
		toggleClass(name, on) { on ? this.classes.add(name) : this.classes.delete(name); },
		setAttribute(name, value) { this.attrs[name] = value; },
		setText(text) { this.text = text; },
		addEventListener(type, handler) { this.handlers[type] = handler; },
		createDiv(childOptions) { return this.createEl("div", childOptions); },
		createEl(tag, childOptions) {
			const child = makeEl(childOptions);
			this.children.push(child);
			return child;
		},
	});
`;
const { StyleRuntime } = await loadModule("../src/runtime.ts", { obsidianStub });
const { FontPickerModal } = await loadModule("../src/picker.ts", { obsidianStub });
const { normalizeSettings } = await loadModule("../src/settings.ts");
const { classifyFont } = await loadModule("../src/catalog.ts");

class FakeFace {
	constructor(family, source, descriptors) { Object.assign(this, { family, source, weight: descriptors.weight }); }
	async load() {
		if (this.source.includes("broken")) throw new Error("unreadable");
		return this;
	}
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

function makePicker(paths, favorites = []) {
	return new FontPickerModal({}, {
		entries: paths.map(classifyFont),
		favorites: () => favorites,
		text: (key) => key,
		resourceFor: (path) => path,
		choose() {},
		toggleFavorite(path) {
			favorites = favorites.includes(path) ? favorites.filter((item) => item !== path) : [...favorites, path];
		},
	});
}

test("a bold file is registered next to the regular one in every window", async () => {
	const settingsDoc = fakeWindow();
	const runtime = makeRuntime(() => settingsDoc);
	const outcome = await runtime.apply(config, "fonts/a-Bold.ttf");
	assert.deepEqual(outcome, { status: "applied", bold: true });
	for (const doc of [document, settingsDoc]) {
		assert.deepEqual([...doc.fonts].map((face) => face.weight), ["400", "600 900"]);
	}
	await runtime.apply(config);
	assert.deepEqual([...document.fonts].map((face) => face.weight), ["400"]);
});

test("an unreadable bold file falls back to synthesized bold", async () => {
	const runtime = makeRuntime(() => undefined);
	const outcome = await runtime.apply(config, "fonts/broken-Bold.ttf");
	assert.deepEqual(outcome, { status: "applied", bold: false });
	assert.equal(document.fonts.size, 1);
});

test("the picker marks a font file it cannot read", async () => {
	const doc = fakeWindow();
	globalThis.modalEl = { ownerDocument: doc };
	const modal = makePicker(["fonts/broken.ttf", "fonts/ok.ttf"]);
	modal.onOpen();
	for (const { el } of modal.drawn) doc.defaultView.observers[0].show(el);
	await settle();
	const [broken, ok] = modal.drawn.map(({ el }) => el.children[0].children);
	assert.ok(broken[0].classes.has("is-unreadable"));
	assert.equal(broken[1].text, "pickerUnreadable");
	assert.ok(!ok[0].classes.has("is-unreadable"));
});

test("favorites come first, and the star does not choose the row", () => {
	globalThis.modalEl = { ownerDocument: fakeWindow() };
	const modal = makePicker(["fonts/a.ttf", "fonts/b.ttf", "fonts/c.ttf"], ["fonts/c.ttf"]);
	modal.onOpen();
	const order = () => modal.getSuggestions("").map((entry) => entry.fileName);
	assert.deepEqual(order(), ["c.ttf", "a.ttf", "b.ttf"]);

	const star = modal.drawn[2].el.children[1];
	let stopped = false;
	star.handlers.click({ preventDefault() {}, stopPropagation() { stopped = true; } });
	assert.ok(stopped);
	assert.equal(star.attrs["aria-pressed"], "true");
	assert.deepEqual(order(), ["b.ttf", "c.ttf", "a.ttf"]);
});

test("the picker previews a font when its row comes into view, from the first open", () => {
	const doc = fakeWindow();
	globalThis.modalEl = { ownerDocument: doc };
	const modal = makePicker(["fonts/a.ttf", "fonts/b.ttf"]);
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
