import { Notice, Plugin, TAbstractFile } from "obsidian";
import { addRecent, FontideSettings, normalizeSettings, toggleFavorite } from "./src/settings";
import { StyleRuntime, ApplyOutcome } from "./src/runtime";
import {
	classifyFont,
	collectFontPaths,
	favoritesFirst,
	findBoldFile,
	FontEntry,
	isFontFileName,
	fileNameOf,
	MAX_SEARCH_RESULTS,
} from "./src/catalog";
import { MessageKey, translate } from "./src/i18n";
import { FontideSettingTab } from "./src/settingsTab";
import { FontPickerModal } from "./src/picker";

const RELOAD_DELAY_MS = 300;

export default class FontidePlugin extends Plugin {
	config: FontideSettings = normalizeSettings(null);
	private runtime!: StyleRuntime;
	private tab: FontideSettingTab | null = null;
	private saveChain: Promise<void> = Promise.resolve();
	private reloadTimer: number | undefined;
	private applyRun = 0;
	/** Bold file that belongs to the selected font, "" when there is none. */
	boldPath = "";

	async onload(): Promise<void> {
		const stored: unknown = await this.loadData();
		this.config = normalizeSettings(stored);
		this.runtime = new StyleRuntime(this.app, () => this.tab?.containerEl.ownerDocument);

		this.tab = new FontideSettingTab(this.app, this);
		this.addSettingTab(this.tab);

		this.addCommand({
			id: "choose-font",
			name: this.text("commandChoose"),
			callback: () => {
				void this.openPicker();
			},
		});
		this.addCommand({
			id: "reload-font",
			name: this.text("commandReload"),
			callback: () => {
				void this.reloadWithNotice();
			},
		});
		this.addCommand({
			id: "toggle-enabled",
			name: this.text("commandToggle"),
			callback: () => {
				void this.toggleEnabled();
			},
		});

		this.registerEvent(this.app.workspace.on("layout-change", () => this.runtime.sync()));
		this.registerEvent(this.app.vault.on("modify", (file) => this.watchFile(file.path)));
		this.registerEvent(this.app.vault.on("rename", (file, before) => this.onRenamed(file, before)));
		this.registerEvent(this.app.vault.on("delete", (file) => this.watchFile(file.path)));
		this.register(() => window.clearTimeout(this.reloadTimer));
		this.registerInterval(window.setInterval(() => this.runtime.sync(), 1500));

		const outcome = await this.applyFont();
		if (outcome.status === "applied" && !stored) await this.persist();
	}

	onunload(): void {
		this.runtime.dispose();
	}

	text(key: MessageKey, params?: Record<string, string>): string {
		return translate(this.config.language, key, params);
	}

	private get vaultFs() {
		const { adapter } = this.app.vault;
		return adapter;
	}

	async persist(): Promise<void> {
		this.config = normalizeSettings(this.config);
		const snapshot = normalizeSettings(this.config);
		this.saveChain = this.saveChain.catch(() => undefined).then(() => this.saveData(snapshot));
		await this.saveChain;
	}

	async listFontEntries(): Promise<FontEntry[]> {
		const entries = (await this.listFontPaths()).map((key) => classifyFont(key));
		return favoritesFirst(entries, this.config.favorites).slice(0, MAX_SEARCH_RESULTS);
	}

	private listFontPaths(): Promise<string[]> {
		return collectFontPaths(this.vaultFs, this.app.vault.configDir, this.config.fontFolder);
	}

	/** Finds the matching bold file, then applies both. A newer call makes this one stale. */
	private async applyConfig(): Promise<ApplyOutcome> {
		const run = ++this.applyRun;
		const { fontPath, weights } = this.config;
		const boldPath = fontPath ? findBoldFile(await this.listFontPaths(), fontPath, weights.bold) : "";
		if (run !== this.applyRun) return { status: "stale" };
		const outcome = await this.runtime.apply(this.config, this.config.boldFile ? boldPath : "");
		if (run === this.applyRun) {
			const unreadable =
				this.config.boldFile && this.config.enabled && outcome.status === "applied" && !outcome.bold;
			this.boldPath = unreadable ? "" : boldPath;
		}
		return outcome;
	}

	async applyFont(): Promise<ApplyOutcome> {
		const outcome = await this.applyConfig();
		if (outcome.status === "failed") {
			const noticeText =
				outcome.reason === "missing"
					? this.text("fontMissing")
					: this.text("fontLoadFailed", { detail: outcome.detail ?? outcome.reason });
			new Notice(`Fontide: ${noticeText}`);
		}
		return outcome;
	}

	async reloadWithNotice(): Promise<boolean> {
		const outcome = await this.applyFont();
		if (outcome.status !== "applied") return false;
		new Notice(`Fontide: ${this.text("reloaded")}`);
		return true;
	}

	/** Applies the font to windows opened since the last apply. */
	syncWindows(): void {
		this.runtime.sync();
	}

	refreshStyle(): void {
		this.runtime.refresh(this.config);
	}

	async selectFont(key: string): Promise<boolean> {
		const previous = this.config.fontPath;
		this.config.fontPath = key;
		const outcome = await this.applyFont();
		// A newer selection is already being applied; leave it alone.
		if (outcome.status === "stale") return false;
		if (outcome.status === "failed") {
			this.config.fontPath = previous;
			await this.applyConfig();
			return false;
		}
		if (key) this.config.recents = addRecent(this.config.recents, key);
		await this.persist();
		return true;
	}

	async toggleEnabled(): Promise<void> {
		this.config.enabled = !this.config.enabled;
		const outcome = await this.applyFont();
		if (outcome.status !== "applied") return;
		await this.persist();
		new Notice(`Fontide: ${this.text(this.config.enabled ? "toggledOn" : "toggledOff")}`);
		this.refreshTab();
	}

	async resetAll(): Promise<void> {
		// Favorites are a hand-picked list, not a setting.
		this.config = normalizeSettings({ favorites: this.config.favorites });
		await this.persist();
		await this.applyConfig();
		new Notice(`Fontide: ${this.text("resetDone")}`);
		this.refreshTab();
	}

	async importFont(file: File): Promise<void> {
		if (!isFontFileName(file.name)) {
			new Notice(`Fontide: ${this.text("unsupported")}`);
			return;
		}
		const vaultFs = this.vaultFs;
		const targetFolder = this.config.fontFolder || `${this.app.vault.configDir}/fonts`;
		const baseName = fileNameOf(file.name.split("\\").join("/"));
		const target = `${targetFolder}/${baseName}`;
		try {
			if (!(await vaultFs.exists(targetFolder))) await vaultFs.mkdir(targetFolder);
			if (await vaultFs.exists(target)) {
				if (await this.selectFont(target)) {
					new Notice(`Fontide: ${this.text("existing", { name: baseName })}`);
				}
				this.refreshTab();
				return;
			}
			await vaultFs.writeBinary(target, await file.arrayBuffer());
			const applied = await this.selectFont(target);
			if (applied) new Notice(`Fontide: ${this.text("imported", { name: baseName })}`);
			this.refreshTab();
		} catch (err) {
			new Notice(`Fontide: ${this.text("importFailed", { detail: String(err) })}`);
		}
	}

	async openPicker(onDone?: () => void): Promise<void> {
		const entries = await this.listFontEntries();
		if (entries.length === 0) {
			new Notice(`Fontide: ${this.text("noFonts")}`);
			return;
		}
		const modal = new FontPickerModal(this.app, {
			entries,
			favorites: () => this.config.favorites,
			text: (key) => this.text(key),
			resourceFor: (path) => this.vaultFs.getResourcePath(path),
			choose: (entry) => {
				void this.selectFont(entry.path).then((ok) => {
					if (!ok) return;
					onDone?.();
					this.refreshTab();
				});
			},
			toggleFavorite: (path) => {
				this.config.favorites = toggleFavorite(this.config.favorites, path);
				void this.persist();
			},
		});
		modal.open();
	}

	private refreshTab(): void {
		this.tab?.refresh();
	}

	private watchFile(changed: string): void {
		if (!changed || (changed !== this.config.fontPath && changed !== this.boldPath)) return;
		window.clearTimeout(this.reloadTimer);
		this.reloadTimer = window.setTimeout(() => {
			void this.reloadWithNotice();
		}, RELOAD_DELAY_MS);
	}

	private onRenamed(file: TAbstractFile, before: string): void {
		const { fontPath, recents, favorites } = this.config;
		const follow = (path: string) => (path === before ? file.path : path);
		if (![fontPath, this.boldPath, ...recents, ...favorites].includes(before)) return;
		this.config.fontPath = follow(fontPath);
		this.config.recents = recents.map(follow);
		this.config.favorites = favorites.map(follow);
		const inUse = before === fontPath || before === this.boldPath;
		void this.persist().then(() => (inUse ? this.applyFont() : undefined));
	}
}
