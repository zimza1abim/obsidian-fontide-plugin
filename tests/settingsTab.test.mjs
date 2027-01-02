import test from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load.mjs";

const { FontideSettingTab } = await loadModule("../src/settingsTab.ts", {
	obsidianStub: `
		export class PluginSettingTab {
			constructor(app) {
				this.app = app;
				this.containerEl = { addClass() {} };
				this.updates = 0;
			}
			update() { this.updates++; }
		}
		export const requireApiVersion = () => true;
		export const setIcon = () => {};
	`,
});
const { normalizeSettings } = await loadModule("../src/settings.ts");
const { translate } = await loadModule("../src/i18n.ts");

function makeTab(raw) {
	const plugin = {
		config: normalizeSettings(raw),
		manifest: { version: "0.0.0" },
		text(key, params) {
			return translate(this.config.language, key, params);
		},
	};
	return new FontideSettingTab({ vault: { configDir: ".obsidian" } }, plugin);
}

const searchableRows = (tab) =>
	tab
		.getSettingDefinitions()
		.flatMap((group) => group.items)
		.filter((item) => item.searchable !== false);

test("every setting is declared for settings search", () => {
	assert.deepEqual(
		searchableRows(makeTab({})).map((row) => row.name),
		[
			"Font", "Body size", "Title size", "Menu size", "Line spacing", "Letter spacing", "Recent",
			"Base weight", "Bold weight", "Use the bold font file", "Synthesize bold", "Synthesize italic",
			"Font folder", "Import from this device", "Use everywhere",
			"Language", "Reset all settings",
		]
	);
});

test("rows follow the plugin language and stay findable in the other one", () => {
	const row = searchableRows(makeTab({ language: "ko" })).find((item) => item.name === "본문 크기");
	assert.ok(row.aliases.includes("Body size"));
});

test("row names are unique within a group, since Obsidian keys rows by name", () => {
	for (const language of ["en", "ko"]) {
		for (const group of makeTab({ language }).getSettingDefinitions()) {
			const names = group.items.map((item) => item.name);
			assert.equal(new Set(names).size, names.length);
		}
	}
});

test("the recent fonts row is hidden until there is one", () => {
	const recent = (raw) => searchableRows(makeTab(raw)).find((item) => item.name === "Recent");
	assert.equal(recent({}).visible(), false);
	assert.equal(recent({ recents: ["fonts/a.ttf"] }).visible(), true);
});

test("refresh goes through update() on declarative app versions", () => {
	const tab = makeTab({});
	tab.refresh();
	assert.equal(tab.updates, 1);
});

test("closing the tab writes a change that was still waiting to be saved", () => {
	globalThis.window = globalThis;
	const tab = makeTab({});
	let saves = 0;
	tab.plugin.persist = async () => void saves++;
	tab.scheduleSave();
	tab.hide();
	assert.equal(saves, 1);
	tab.hide();
	assert.equal(saves, 1);
});
