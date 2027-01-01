import type { Language } from "./i18n";

export const SETTINGS_SCHEMA = 2;

export interface SizeSettings {
	body: number;
	title: number;
	menu: number;
}

export interface WeightSettings {
	base: number;
	bold: number;
}

export interface SynthesisSettings {
	bold: boolean;
	italic: boolean;
}

export interface FontideSettings {
	schema: number;
	language: Language;
	enabled: boolean;
	fontFolder: string;
	fontPath: string;
	sizes: SizeSettings;
	weights: WeightSettings;
	synthesis: SynthesisSettings;
	recents: string[];
}

export const SIZE_LIMITS: Record<keyof SizeSettings, { min: number; max: number }> = {
	body: { min: 10, max: 48 },
	title: { min: 12, max: 72 },
	menu: { min: 10, max: 32 },
};

export const WEIGHT_MIN = 100;
export const WEIGHT_MAX = 900;
export const MAX_RECENTS = 5;

export function defaultSettings(): FontideSettings {
	return {
		schema: SETTINGS_SCHEMA,
		language: "en",
		enabled: true,
		fontFolder: "",
		fontPath: "",
		sizes: { body: 20, title: 30, menu: 16 },
		weights: { base: 400, bold: 700 },
		synthesis: { bold: true, italic: true },
		recents: [],
	};
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
	const numeric = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
	if (!Number.isFinite(numeric)) return fallback;
	const rounded = Math.round(numeric);
	return Math.min(max, Math.max(min, rounded));
}

function boundedWeight(value: unknown, fallback: number): number {
	if (!Number.isFinite(Number(value))) return fallback;
	return boundedNumber(value, fallback, WEIGHT_MIN, WEIGHT_MAX);
}

function booleanOr(value: unknown, fallback: boolean): boolean {
	return typeof value === "boolean" ? value : fallback;
}

function cleanFolder(value: unknown): string {
	if (typeof value !== "string") return "";
	return value.trim().replace(/^\/+/, "").replace(/\/+$/, "");
}

function cleanRecents(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const ordered: string[] = [];
	for (const item of value) {
		if (typeof item !== "string" || item === "") continue;
		if (!ordered.includes(item)) ordered.push(item);
		if (ordered.length >= MAX_RECENTS) break;
	}
	return ordered;
}

/**
 * Accepts the current nested layout, the previous flat Fontide layout
 * (`noteSize`, `fontPath`, `syntheticBold`, ...), and anything malformed.
 * Always returns a complete, bounded settings object.
 */
export function normalizeSettings(raw: unknown): FontideSettings {
	const src = asRecord(raw);
	const defaults = defaultSettings();
	const sizesRaw = asRecord(src.sizes);
	const weightsRaw = asRecord(src.weights);
	const synthRaw = asRecord(src.synthesis);

	const language: Language = src.language === "ko" ? "ko" : "en";
	const pickSize = (nested: unknown, legacy: unknown, fallback: number, min: number, max: number) =>
		boundedNumber(nested !== undefined ? nested : legacy, fallback, min, max);

	return {
		schema: SETTINGS_SCHEMA,
		language,
		enabled: booleanOr(src.enabled, defaults.enabled),
		fontFolder: cleanFolder(src.fontFolder),
		fontPath: typeof src.fontPath === "string" ? src.fontPath : "",
		sizes: {
			body: pickSize(sizesRaw.body, src.noteSize, defaults.sizes.body, SIZE_LIMITS.body.min, SIZE_LIMITS.body.max),
			title: pickSize(sizesRaw.title, src.titleSize, defaults.sizes.title, SIZE_LIMITS.title.min, SIZE_LIMITS.title.max),
			menu: pickSize(sizesRaw.menu, src.menuSize, defaults.sizes.menu, SIZE_LIMITS.menu.min, SIZE_LIMITS.menu.max),
		},
		weights: {
			base: boundedWeight(weightsRaw.base !== undefined ? weightsRaw.base : src.weight, defaults.weights.base),
			bold: boundedWeight(weightsRaw.bold !== undefined ? weightsRaw.bold : src.boldWeight, defaults.weights.bold),
		},
		synthesis: {
			bold: booleanOr(synthRaw.bold !== undefined ? synthRaw.bold : src.syntheticBold, defaults.synthesis.bold),
			italic: booleanOr(synthRaw.italic !== undefined ? synthRaw.italic : src.syntheticItalic, defaults.synthesis.italic),
		},
		recents: cleanRecents(src.recents),
	};
}

export function addRecent(recents: string[], key: string): string[] {
	if (!key) return cleanRecents(recents);
	return cleanRecents([key, ...recents]);
}

/** All selectable CSS weights, ascending. */
export function weightOptions(): number[] {
	const list: number[] = [];
	for (let step = WEIGHT_MIN; step <= WEIGHT_MAX; step += 100) list.push(step);
	return list;
}
