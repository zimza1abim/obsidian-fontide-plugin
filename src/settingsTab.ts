import { App, PluginSettingTab, setIcon } from "obsidian";
import type FontidePlugin from "../main";
import { FONT_SUFFIXES } from "./catalog";
import { MessageKey } from "./i18n";
import { MAX_RECENTS, SIZE_LIMITS, weightOptions } from "./settings";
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

const ICON_RELOAD = "refresh-cw";
const ICON_TRASH = "trash-2";

export class FontideSettingTab extends PluginSettingTab {
	// Obsidian 1.7–1.12 call display(). The 1.13 typings mark that member
	// deprecated in favour of getSettingDefinitions, which older app versions
	// do not have, so the classic entry point is kept as an own property.
	readonly display = (): void => {
		this.render();
	};
	private sampleEl: HTMLElement | null = null;
	private previewEl: HTMLElement | null = null;
	private heroEl: HTMLElement | null = null;
	private statusTextEl: HTMLElement | null = null;
	private reloadButton: HTMLElement | null = null;
	private timers = new Set<number>();
	private saveTimer: number | undefined;

	constructor(app: App, private plugin: FontidePlugin) {
		super(app, plugin);
	}

	render(): void {
		this.clearTimers();
		const { containerEl } = this;
		const t: Label = (key, params) => this.plugin.text(key, params);
		containerEl.empty();
		containerEl.addClass("fontide-settings");

		const shell = containerEl.createDiv({ cls: "fontide-shell" });
		this.renderHero(shell, t);
		const grid = shell.createDiv({ cls: "fontide-grid" });
		this.renderStyleCard(grid, t);
		this.renderFilesCard(grid, t);
		this.renderMiscCard(grid, t);
	}

	hide(): void {
		this.clearTimers();
	}

	private rerender(): void {
		this.render();
	}

	private renderHero(parent: HTMLElement, t: Label): void {
		const cfg = this.plugin.config;
		const hero = parent.createEl("section", { cls: "fontide-card fontide-hero fontide-rise fontide-d1" });
		this.heroEl = hero;
		if (!cfg.enabled) hero.addClass("is-off");

		const top = hero.createDiv({ cls: "fontide-hero-top" });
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
			void this.plugin.openPicker(() => this.rerender());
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
				if (ok) this.playReloadFeedback();
			});
		};

		const clear = actions.createEl("button", {
			cls: "fontide-act fontide-danger",
			attr: { type: "button", title: t("actionClear") },
		});
		setIcon(clear, ICON_TRASH);
		clear.createSpan({ text: t("actionClear") });
		clear.onclick = () => {
			void this.plugin.selectFont("").then(() => this.rerender());
		};

		this.renderPreview(hero, t);
		this.renderBars(hero, t);
		this.renderRecents(hero, t);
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

	private renderBars(hero: HTMLElement, t: Label): void {
		const bars = hero.createDiv({ cls: "fontide-bars" });
		for (const key of ["body", "title", "menu"] as SizeKey[]) {
			const limits = SIZE_LIMITS[key];
			const value = this.plugin.config.sizes[key];
			const row = bars.createDiv({ cls: "fontide-bar-row" });
			const head = row.createDiv({ cls: "fontide-bar-head" });
			head.createSpan({ text: t(SLIDER_LABEL_KEYS[key]) });
			const valEl = head.createSpan({ cls: "fontide-bar-value", text: `${value}px` });
			const range = row.createEl("input", {
				cls: "fontide-range",
				attr: {
					type: "range",
					min: String(limits.min),
					max: String(limits.max),
					step: "1",
					value: String(value),
					"aria-label": t(SLIDER_ARIA_KEYS[key]),
				},
			});
			range.setCssProps({ "--fill": `${sliderFill(value, limits.min, limits.max)}%` });
			range.addEventListener("input", () => {
				const next = Number(range.value);
				this.plugin.config.sizes[key] = next;
				valEl.textContent = `${next}px`;
				range.setCssProps({ "--fill": `${sliderFill(next, limits.min, limits.max)}%` });
				this.syncPreview();
				this.syncStatus(t);
				this.plugin.refreshStyle();
				this.scheduleSave();
			});
		}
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
				void this.plugin.selectFont(recentPath).then(() => this.rerender());
			};
		}
	}

	private renderStyleCard(grid: HTMLElement, t: Label): void {
		const card = grid.createEl("section", { cls: "fontide-card fontide-rise fontide-d2" });
		card.createDiv({ cls: "fontide-section-title", text: t("styleHeading") });

		this.addSelectField(card, t("baseWeight"), "base", t);
		this.addSelectField(card, t("boldWeight"), "bold", t);

		this.addSwitchField(
			card,
			t("syntheticBold"),
			t("syntheticBoldDescription"),
			this.plugin.config.synthesis.bold,
			(next) => {
				this.plugin.config.synthesis.bold = next;
				this.afterStyleChange();
			}
		);
		this.addSwitchField(
			card,
			t("syntheticItalic"),
			t("syntheticItalicDescription"),
			this.plugin.config.synthesis.italic,
			(next) => {
				this.plugin.config.synthesis.italic = next;
				this.afterStyleChange();
			}
		);
	}

	private renderFilesCard(grid: HTMLElement, t: Label): void {
		const card = grid.createEl("section", { cls: "fontide-card fontide-rise fontide-d3" });
		card.createDiv({ cls: "fontide-section-title", text: t("filesHeading") });

		const accept = FONT_SUFFIXES.map((ext) => `.${ext}`).join(",");
		const picker = card.createEl("input", {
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

		const folderField = card.createDiv({ cls: "fontide-field fontide-field-column" });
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
			text: t("folderDescription", { configDir: this.app.vault.configDir }),
		});

		const importField = card.createDiv({ cls: "fontide-field" });
		const importLabel = importField.createDiv({ cls: "fontide-field-label" });
		importLabel.createDiv({ cls: "fontide-field-name", text: t("importPick") });
		importField.createEl("button", {
			cls: "fontide-ghost",
			text: t("importButton"),
			attr: { type: "button" },
		}).onclick = () => picker.click();

		this.addSwitchField(card, t("enabled"), "", this.plugin.config.enabled, (next) => {
			void this.setEnabled(next);
		});
	}

	private renderMiscCard(grid: HTMLElement, t: Label): void {
		const card = grid.createEl("section", { cls: "fontide-card fontide-rise fontide-d4" });
		card.createDiv({ cls: "fontide-section-title", text: t("miscHeading") });

		const langField = card.createDiv({ cls: "fontide-field" });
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
			this.rerender();
		};

		const resetField = card.createDiv({ cls: "fontide-field" });
		const resetLabel = resetField.createDiv({ cls: "fontide-field-label" });
		resetLabel.createDiv({ cls: "fontide-field-name", text: t("reset") });
		resetField.createEl("button", {
			cls: "fontide-ghost",
			text: t("resetButton"),
			attr: { type: "button" },
		}).onclick = () => {
			void this.plugin.resetAll().then(() => this.rerender());
		};

		const foot = card.createDiv({ cls: "fontide-field" });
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
		};
	}

	private addSwitchField(
		card: HTMLElement,
		label: string,
		description: string,
		checked: boolean,
		onChange: (next: boolean) => void
	): void {
		const field = card.createDiv({ cls: "fontide-field" });
		const labelBox = field.createDiv({ cls: "fontide-field-label" });
		labelBox.createDiv({ cls: "fontide-field-name", text: label });
		if (description) labelBox.createDiv({ cls: "fontide-field-desc", text: description });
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
	}

	private async setEnabled(next: boolean): Promise<void> {
		this.plugin.config.enabled = next;
		await this.plugin.applyFont();
		await this.plugin.persist();
		this.syncEnabled();
	}

	private syncEnabled(): void {
		const enabled = this.plugin.config.enabled;
		this.heroEl?.toggleClass("is-off", !enabled);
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

	private clearTimers(): void {
		window.clearTimeout(this.saveTimer);
		for (const id of this.timers) window.clearTimeout(id);
		this.timers.clear();
	}
}
