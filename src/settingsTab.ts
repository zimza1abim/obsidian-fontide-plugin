import { App, PluginSettingTab, requireApiVersion, setIcon } from "obsidian";
import type { SettingDefinitionItem, SettingDefinitionRender } from "obsidian";
import type FontidePlugin from "../main";
import { fileNameOf, FONT_SUFFIXES } from "./catalog";
import { MessageKey, messages } from "./i18n";
import { MAX_RECENTS, SIZE_LIMITS, SPACING_LIMITS, weightOptions } from "./settings";
import { sliderFill, statusLine } from "./uiModel";

const WEIGHT_LABEL_KEYS: { [value: number]: MessageKey } = {
	100: "weightThin",
	200: "weightExtraLight",
	300: "weightLight",
	400: "weightRegular",
	500: "weightMedium",
	600: "weightSemiBold",
	700: "weightBold",
	800: "weightExtraBold",
	900: "weightBlack",
};

type Label = (key: MessageKey, params?: Record<string, string>) => string;
type SizeKey = "body" | "title" | "menu";
type SpacingKey = "line" | "letter";

/** One settings row, drawn by the same builder in both entry points. */
interface Row {
	name: MessageKey;
	desc?: string;
	/** Further labels the row should be found by in settings search. */
	keywords?: MessageKey[];
	visible?: () => boolean;
	/** Class for the native row that hosts this one on Obsidian 1.13+. */
	cls?: string;
	build: (parent: HTMLElement) => void;
}

/** A slider in the preview card. */
interface Bar {
	name: MessageKey;
	label: MessageKey;
	min: number;
	max: number;
	step: number;
	get: () => number;
	set: (next: number) => void;
	format: (value: number, t: Label) => string;
}

const SIZE_KEYS: SizeKey[] = ["body", "title", "menu"];
const SPACING_KEYS: SpacingKey[] = ["line", "letter"];

const RELOAD_DIM_MS = 420;
const RELOAD_ANIM_MS = 650;
const SAVE_DELAY_MS = 180;

const SLIDER_LABEL_KEYS: Record<SizeKey, MessageKey> = {
	body: "labelBody",
	title: "labelTitle",
	menu: "labelMenu",
};

const SLIDER_ARIA_KEYS: Record<SizeKey, MessageKey> = {
	body: "bodySize",
	title: "titleSize",
	menu: "menuSize",
};

const SPACING_LABEL_KEYS: Record<SpacingKey, MessageKey> = {
	line: "lineSpacing",
	letter: "letterSpacing",
};

const ICON_RELOAD = "refresh-cw";
const ICON_TRASH = "trash-2";

export class FontideSettingTab extends PluginSettingTab {
	// Obsidian 1.13+ renders getSettingDefinitions() and never calls display().
	// 1.7–1.12 only know display(), so it stays as an own property: the 1.13
	// typings mark the inherited member deprecated.
	readonly display = (): void => {
		this.render();
	};
	private sampleEl: HTMLElement | null = null;
	private previewEl: HTMLElement | null = null;
	private heroTopEl: HTMLElement | null = null;
	private statusTextEl: HTMLElement | null = null;
	private reloadButton: HTMLElement | null = null;
	private boldDescEl: HTMLElement | null = null;
	private timers = new Set<number>();
	private saveTimer: number | undefined;

	constructor(app: App, private plugin: FontidePlugin) {
		super(app, plugin);
		this.containerEl.addClass("fontide-settings");
		if (requireApiVersion("1.13.0")) this.containerEl.addClass("fontide-grouped");
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		const t: Label = (key, params) => this.plugin.text(key, params);
		return [
			{
				type: "group",
				cls: "fontide-card fontide-hero fontide-rise fontide-d1",
				items: this.heroRows(t).map((row) => this.defineRow(row, t)),
			},
			{
				type: "group",
				heading: t("styleHeading"),
				cls: "fontide-card fontide-rise fontide-d2",
				items: this.styleRows(t).map((row) => this.defineRow(row, t)),
			},
			{
				type: "group",
				heading: t("filesHeading"),
				cls: "fontide-card fontide-rise fontide-d3",
				items: this.filesRows(t).map((row) => this.defineRow(row, t)),
			},
			{
				type: "group",
				heading: t("miscHeading"),
				cls: "fontide-card fontide-rise fontide-d4",
				items: [
					...this.miscRows(t).map((row) => this.defineRow(row, t)),
					{
						name: "",
						searchable: false,
						render: (setting) => {
							this.renderCredit(this.hostRow(setting.settingEl), t);
						},
					},
				],
			},
		];
	}

	/** Redraws the tab through whichever entry point this app version uses. */
	refresh(): void {
		if (requireApiVersion("1.13.0")) {
			this.update();
		} else {
			this.render();
		}
	}

	private defineRow(row: Row, t: Label): SettingDefinitionRender {
		// Index both languages, so search works whichever one the app is in.
		const keys = [row.name, ...(row.keywords ?? [])];
		const aliases = [...keys.map((key) => messages.en[key]), ...keys.map((key) => messages.ko[key])];
		return {
			name: t(row.name),
			desc: row.desc,
			aliases: [...new Set(aliases)],
			visible: row.visible,
			// Returns nothing: Obsidian calls a returned value as a cleanup function.
			render: (setting) => {
				row.build(this.hostRow(setting.settingEl, row.cls));
			},
		};
	}

	/** Empties a native setting row so a Fontide builder can draw into it. */
	private hostRow(settingEl: HTMLElement, cls?: string): HTMLElement {
		settingEl.empty();
		settingEl.addClass("fontide-row");
		if (cls) settingEl.addClass(cls);
		return settingEl;
	}

	private render(): void {
		this.finishTimers();
		const { containerEl } = this;
		const t: Label = (key, params) => this.plugin.text(key, params);
		containerEl.empty();

		const shell = containerEl.createDiv({ cls: "fontide-shell" });
		this.renderHero(shell, t);
		const grid = shell.createDiv({ cls: "fontide-grid" });
		this.renderCard(grid, "fontide-d2", t("styleHeading"), this.styleRows(t));
		this.renderCard(grid, "fontide-d3", t("filesHeading"), this.filesRows(t));
		const misc = this.renderCard(grid, "fontide-d4", t("miscHeading"), this.miscRows(t));
		this.renderCredit(misc, t);
	}

	hide(): void {
		this.finishTimers();
	}

	private renderCard(grid: HTMLElement, delayCls: string, heading: string, rows: Row[]): HTMLElement {
		const card = grid.createEl("section", { cls: `fontide-card fontide-rise ${delayCls}` });
		card.createDiv({ cls: "fontide-section-title", text: heading });
		for (const row of rows) row.build(card);
		return card;
	}

	private heroRows(t: Label): Row[] {
		return [
			{
				name: "font",
				keywords: ["actionChange", "actionReload", "actionClear", "previewKicker"],
				cls: "fontide-row-font",
				build: (parent) => this.renderFont(parent, t),
			},
			...this.bars().map((bar): Row => ({
				name: bar.name,
				cls: "fontide-row-bar",
				build: (parent) => this.renderBar(parent, bar, t),
			})),
			{
				name: "recentFonts",
				visible: () => this.plugin.config.recents.length > 0,
				build: (parent) => this.renderRecents(parent, t),
			},
		];
	}

	private renderHero(parent: HTMLElement, t: Label): void {
		const hero = parent.createEl("section", { cls: "fontide-card fontide-hero fontide-rise fontide-d1" });
		this.renderFont(hero, t);
		const bars = hero.createDiv({ cls: "fontide-bars" });
		for (const bar of this.bars()) this.renderBar(bars, bar, t);
		this.renderRecents(hero, t);
	}

	private renderFont(parent: HTMLElement, t: Label): void {
		const cfg = this.plugin.config;
		const top = parent.createDiv({ cls: "fontide-hero-top" });
		this.heroTopEl = top;
		this.plugin.syncWindows();
		if (!cfg.enabled) top.addClass("is-off");

		const idBlock = top.createDiv({ cls: "fontide-font-id" });
		const fileName = cfg.fontPath ? cfg.fontPath.slice(cfg.fontPath.lastIndexOf("/") + 1) : "";
		const nameEl = idBlock.createDiv({ cls: "fontide-font-name", text: fileName || t("notSelected") });
		if (!fileName) nameEl.addClass("is-muted");
		const pill = idBlock.createDiv({ cls: "fontide-status" });
		pill.createSpan({ cls: "fontide-dot" });
		this.statusTextEl = pill.createSpan({ cls: "fontide-status-text" });
		this.syncStatus(t);

		const actions = top.createDiv({
			cls: "fontide-actions",
			attr: { role: "group", "aria-label": t("actionsLabel") },
		});
		actions.createEl("button", {
			cls: "fontide-act fontide-primary",
			text: t("actionChange"),
			attr: { type: "button" },
		}).onclick = () => {
			void this.plugin.openPicker(() => this.refresh());
		};

		const reload = actions.createEl("button", {
			cls: "fontide-act",
			attr: { type: "button", title: t("actionReload") },
		});
		this.reloadButton = reload;
		setIcon(reload, ICON_RELOAD);
		reload.createSpan({ text: t("actionReload") });
		reload.createSpan({ cls: "fontide-flash" });
		reload.onclick = () => {
			void this.plugin.reloadWithNotice().then((ok) => {
				if (!ok) return;
				this.playReloadFeedback();
				this.syncBold();
			});
		};

		const clear = actions.createEl("button", {
			cls: "fontide-act fontide-danger",
			attr: { type: "button", title: t("actionClear") },
		});
		setIcon(clear, ICON_TRASH);
		clear.createSpan({ text: t("actionClear") });
		clear.onclick = () => {
			void this.plugin.selectFont("").then(() => this.refresh());
		};

		this.renderPreview(parent, t);
	}

	private renderPreview(hero: HTMLElement, t: Label): void {
		const preview = hero.createDiv({ cls: "fontide-preview" });
		this.previewEl = preview;
		preview.createDiv({ cls: "fontide-kicker", text: t("previewKicker") });
		const sample = preview.createDiv({ cls: "fontide-sample" });
		this.sampleEl = sample;
		sample.createSpan({ cls: "fontide-sample-title", text: t("sampleHeadline") });
		const line = sample.createDiv({ cls: "fontide-sample-line" });
		line.append(`${t("sampleText")} · `);
		line.createEl("strong", { text: t("sampleBold") });
		line.append(" · ");
		line.createEl("em", { text: t("sampleItalic") });
		line.append(" · ");
		line.createEl("code", { text: t("sampleCode") });
		sample.createDiv({ cls: "fontide-sample-quote", text: t("sampleQuote") });
		this.syncPreview();
	}

	private bars(): Bar[] {
		const sizes = SIZE_KEYS.map((key): Bar => ({
			name: SLIDER_ARIA_KEYS[key],
			label: SLIDER_LABEL_KEYS[key],
			...SIZE_LIMITS[key],
			step: 1,
			get: () => this.plugin.config.sizes[key],
			set: (next) => (this.plugin.config.sizes[key] = next),
			format: (value) => `${value}px`,
		}));
		const spacing = SPACING_KEYS.map((key): Bar => ({
			name: SPACING_LABEL_KEYS[key],
			label: SPACING_LABEL_KEYS[key],
			...SPACING_LIMITS[key],
			get: () => this.plugin.config.spacing[key],
			set: (next) => (this.plugin.config.spacing[key] = next),
			format: (value, t) => {
				if (value === SPACING_LIMITS[key].default) return t("spacingDefault");
				return key === "line" ? (value / 100).toFixed(2) : `${value > 0 ? "+" : ""}${value}%`;
			},
		}));
		return [...sizes, ...spacing];
	}

	private renderBar(parent: HTMLElement, bar: Bar, t: Label): void {
		const value = bar.get();
		const row = parent.createDiv({ cls: "fontide-bar-row" });
		const head = row.createDiv({ cls: "fontide-bar-head" });
		head.createSpan({ text: t(bar.label) });
		const valEl = head.createSpan({ cls: "fontide-bar-value", text: bar.format(value, t) });
		const range = row.createEl("input", {
			cls: "fontide-range",
			attr: {
				type: "range",
				min: String(bar.min),
				max: String(bar.max),
				step: String(bar.step),
				value: String(value),
				"aria-label": t(bar.name),
				"aria-valuetext": bar.format(value, t),
			},
		});
		range.setCssProps({ "--fill": `${sliderFill(value, bar.min, bar.max)}%` });
		range.addEventListener("input", () => {
			const next = Number(range.value);
			bar.set(next);
			valEl.textContent = bar.format(next, t);
			range.setAttribute("aria-valuetext", bar.format(next, t));
			range.setCssProps({ "--fill": `${sliderFill(next, bar.min, bar.max)}%` });
			this.syncPreview();
			this.syncStatus(t);
			this.plugin.refreshStyle();
			this.scheduleSave();
		});
	}

	private renderRecents(hero: HTMLElement, t: Label): void {
		const recents = this.plugin.config.recents.slice(0, MAX_RECENTS);
		if (recents.length === 0) return;
		const row = hero.createDiv({ cls: "fontide-recents" });
		row.createSpan({ cls: "fontide-recents-label", text: t("recentFonts") });
		for (const recentPath of recents) {
			const recentName = recentPath.slice(recentPath.lastIndexOf("/") + 1);
			const chip = row.createEl("button", { cls: "fontide-chip", text: recentName, attr: { type: "button" } });
			chip.onclick = () => {
				void this.plugin.selectFont(recentPath).then(() => this.refresh());
			};
		}
	}

	private styleRows(t: Label): Row[] {
		return [
			{ name: "baseWeight", build: (parent) => this.addSelectField(parent, t("baseWeight"), "base", t) },
			{ name: "boldWeight", build: (parent) => this.addSelectField(parent, t("boldWeight"), "bold", t) },
			{
				name: "boldFile",
				desc: this.boldDescription(t),
				build: (parent) => {
					this.boldDescEl = this.addSwitchField(
						parent,
						t("boldFile"),
						this.boldDescription(t),
						this.plugin.config.boldFile,
						(next) => {
							this.plugin.config.boldFile = next;
							void this.reapplyFont();
						}
					);
				},
			},
			{
				name: "syntheticBold",
				desc: t("syntheticBoldDescription"),
				build: (parent) =>
					this.addSwitchField(
						parent,
						t("syntheticBold"),
						t("syntheticBoldDescription"),
						this.plugin.config.synthesis.bold,
						(next) => {
							this.plugin.config.synthesis.bold = next;
							this.afterStyleChange();
						}
					),
			},
			{
				name: "syntheticItalic",
				desc: t("syntheticItalicDescription"),
				build: (parent) =>
					this.addSwitchField(
						parent,
						t("syntheticItalic"),
						t("syntheticItalicDescription"),
						this.plugin.config.synthesis.italic,
						(next) => {
							this.plugin.config.synthesis.italic = next;
							this.afterStyleChange();
						}
					),
			},
		];
	}

	private filesRows(t: Label): Row[] {
		return [
			{
				name: "folder",
				desc: this.folderDescription(t),
				build: (parent) => this.renderFolder(parent, t),
			},
			{ name: "importPick", build: (parent) => this.renderImport(parent, t) },
			{
				name: "enabled",
				build: (parent) =>
					this.addSwitchField(parent, t("enabled"), "", this.plugin.config.enabled, (next) => {
						void this.setEnabled(next);
					}),
			},
		];
	}

	private folderDescription(t: Label): string {
		return t("folderDescription", { configDir: this.app.vault.configDir });
	}

	private renderFolder(parent: HTMLElement, t: Label): void {
		const folderField = parent.createDiv({ cls: "fontide-field fontide-field-column" });
		folderField.createDiv({ cls: "fontide-field-name", text: t("folder") });
		const field = folderField.createEl("input", {
			cls: "fontide-textfield",
			attr: {
				type: "text",
				placeholder: t("folderPlaceholder"),
				"aria-label": t("folder"),
			},
		});
		field.value = this.plugin.config.fontFolder;
		field.addEventListener("input", () => {
			this.plugin.config.fontFolder = field.value.trim().replace(/^\/+/, "").replace(/\/+$/, "");
			this.scheduleSave();
		});
		folderField.createDiv({
			cls: "fontide-field-desc",
			text: this.folderDescription(t),
		});
	}

	private renderImport(parent: HTMLElement, t: Label): void {
		const importField = parent.createDiv({ cls: "fontide-field" });
		const importLabel = importField.createDiv({ cls: "fontide-field-label" });
		importLabel.createDiv({ cls: "fontide-field-name", text: t("importPick") });
		const accept = FONT_SUFFIXES.map((ext) => `.${ext}`).join(",");
		const picker = importField.createEl("input", {
			type: "file",
			cls: "fontide-file-input",
			attr: { accept },
		});
		picker.hidden = true;
		picker.onchange = () => {
			const chosen = picker.files?.[0];
			picker.value = "";
			if (chosen) void this.plugin.importFont(chosen);
		};

		importField.createEl("button", {
			cls: "fontide-ghost",
			text: t("importButton"),
			attr: { type: "button" },
		}).onclick = () => picker.click();
	}

	private miscRows(t: Label): Row[] {
		return [
			{ name: "language", build: (parent) => this.renderLanguage(parent, t) },
			{ name: "reset", build: (parent) => this.renderReset(parent, t) },
		];
	}

	private renderLanguage(parent: HTMLElement, t: Label): void {
		const langField = parent.createDiv({ cls: "fontide-field" });
		const langLabel = langField.createDiv({ cls: "fontide-field-label" });
		langLabel.createDiv({ cls: "fontide-field-name", text: t("language") });
		const select = langField.createEl("select", {
			cls: "fontide-select",
			attr: { "aria-label": t("language") },
		});
		const choices: Array<[string, string]> = [
			["en", "English"],
			["ko", "한국어"],
		];
		for (const [value, caption] of choices) {
			select.createEl("option", { text: caption, attr: { value } });
		}
		select.value = this.plugin.config.language;
		select.onchange = () => {
			this.plugin.config.language = select.value === "ko" ? "ko" : "en";
			void this.plugin.persist();
			this.refresh();
		};
	}

	private renderReset(parent: HTMLElement, t: Label): void {
		const resetField = parent.createDiv({ cls: "fontide-field" });
		const resetLabel = resetField.createDiv({ cls: "fontide-field-label" });
		resetLabel.createDiv({ cls: "fontide-field-name", text: t("reset") });
		resetField.createEl("button", {
			cls: "fontide-ghost",
			text: t("resetButton"),
			attr: { type: "button" },
		}).onclick = () => {
			void this.plugin.resetAll().then(() => this.refresh());
		};
	}

	private renderCredit(parent: HTMLElement, t: Label): void {
		const foot = parent.createDiv({ cls: "fontide-field" });
		foot.createDiv({ cls: "fontide-footnote", text: t("credit", { version: this.plugin.manifest.version }) });
	}

	private addSelectField(card: HTMLElement, label: string, key: "base" | "bold", t: Label): void {
		const field = card.createDiv({ cls: "fontide-field" });
		const labelBox = field.createDiv({ cls: "fontide-field-label" });
		labelBox.createDiv({ cls: "fontide-field-name", text: label });
		const select = field.createEl("select", {
			cls: "fontide-select",
			attr: { "aria-label": label },
		});
		for (const step of weightOptions()) {
			const labelKey = WEIGHT_LABEL_KEYS[step];
			const caption = labelKey ? t(labelKey) : String(step);
			select.createEl("option", { text: `${step} · ${caption}`, attr: { value: String(step) } });
		}
		select.value = String(this.plugin.config.weights[key]);
		select.onchange = () => {
			this.plugin.config.weights[key] = Number(select.value);
			this.afterStyleChange();
			// Another bold weight can mean another bold file.
			if (key === "bold") void this.reapplyFont();
		};
	}

	private addSwitchField(
		card: HTMLElement,
		label: string,
		description: string,
		checked: boolean,
		onChange: (next: boolean) => void
	): HTMLElement | null {
		const field = card.createDiv({ cls: "fontide-field" });
		const labelBox = field.createDiv({ cls: "fontide-field-label" });
		labelBox.createDiv({ cls: "fontide-field-name", text: label });
		const descEl = description ? labelBox.createDiv({ cls: "fontide-field-desc", text: description }) : null;
		const sw = field.createEl("button", {
			cls: "fontide-switch",
			attr: {
				type: "button",
				role: "switch",
				"aria-checked": checked ? "true" : "false",
				"aria-label": label,
			},
		});
		sw.onclick = () => {
			const next = sw.getAttribute("aria-checked") !== "true";
			sw.setAttribute("aria-checked", next ? "true" : "false");
			onChange(next);
		};
		return descEl;
	}

	private boldDescription(t: Label): string {
		const { boldPath } = this.plugin;
		return boldPath ? t("boldFileFound", { name: fileNameOf(boldPath) }) : t("boldFileMissing");
	}

	private syncBold(): void {
		this.boldDescEl?.setText(this.boldDescription((key, params) => this.plugin.text(key, params)));
	}

	private async reapplyFont(): Promise<void> {
		await this.plugin.applyFont();
		await this.plugin.persist();
		this.syncBold();
	}

	private async setEnabled(next: boolean): Promise<void> {
		this.plugin.config.enabled = next;
		await this.plugin.applyFont();
		await this.plugin.persist();
		this.syncEnabled();
	}

	private syncEnabled(): void {
		const enabled = this.plugin.config.enabled;
		this.heroTopEl?.toggleClass("is-off", !enabled);
		this.syncPreview();
		this.syncStatus((key, params) => this.plugin.text(key, params));
	}

	private syncPreview(): void {
		const preview = this.previewEl;
		const sample = this.sampleEl;
		if (!preview || !sample) return;
		const cfg = this.plugin.config;
		preview.setCssProps({
			"--sample-body": `${cfg.sizes.body}px`,
			"--sample-title": `${cfg.sizes.title}px`,
			// Empty removes the property, which brings the stylesheet's own value back.
			"--sample-line": cfg.spacing.line === SPACING_LIMITS.line.default ? "" : String(cfg.spacing.line / 100),
		});
		const dimmed = !cfg.enabled || !cfg.fontPath;
		sample.toggleClass("is-dim", dimmed);
	}

	private syncStatus(t: (key: MessageKey, params?: Record<string, string>) => string): void {
		if (!this.statusTextEl) return;
		this.statusTextEl.textContent = statusLine(this.plugin.config, (key, params) => t(key, params));
	}

	private afterStyleChange(): void {
		this.syncPreview();
		this.syncStatus((key, params) => this.plugin.text(key, params));
		this.plugin.refreshStyle();
		this.scheduleSave();
	}

	private playReloadFeedback(): void {
		const button = this.reloadButton;
		const sample = this.sampleEl;
		if (button) {
			button.removeClass("is-spin", "is-did");
			void button.offsetWidth;
			button.addClass("is-spin", "is-did");
			this.later(() => button.removeClass("is-spin", "is-did"), RELOAD_ANIM_MS);
		}
		if (sample) {
			sample.addClass("is-loading");
			this.later(() => sample.removeClass("is-loading"), RELOAD_DIM_MS);
		}
	}

	private scheduleSave(): void {
		window.clearTimeout(this.saveTimer);
		this.saveTimer = window.setTimeout(() => {
			this.saveTimer = undefined;
			void this.plugin.persist();
		}, SAVE_DELAY_MS);
	}

	private later(fn: () => void, ms: number): void {
		const id = window.setTimeout(() => {
			this.timers.delete(id);
			fn();
		}, ms);
		this.timers.add(id);
	}

	/** Cancels animations, and writes a pending change now instead of dropping it. */
	private finishTimers(): void {
		if (this.saveTimer !== undefined) {
			window.clearTimeout(this.saveTimer);
			this.saveTimer = undefined;
			void this.plugin.persist();
		}
		for (const id of this.timers) window.clearTimeout(id);
		this.timers.clear();
	}
}
