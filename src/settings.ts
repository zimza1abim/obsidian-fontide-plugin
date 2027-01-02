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

/** Whole numbers, so they survive the same rounding as every other setting. */
export interface SpacingSettings {
	/** Note line height in percent. */
	line: number;
	/** Letter spacing in hundredths of an em. */
	letter: number;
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
	spacing: SpacingSettings;
	/** Use the family's own bold file when there is one. */
	boldFile: boolean;
	recents: string[];
	favorites: string[];
}

export const SIZE_LIMITS: Record<keyof SizeSettings, { min: number; max: number }> = {
	body: { min: 10, max: 48 },
	title: { min: 12, max: 72 },
	menu: { min: 10, max: 32 },
};

/** The defaults leave Obsidian's own spacing alone. */
export const SPACING_LIMITS: Record<keyof SpacingSettings, { min: number; max: number; step: number; default: number }> = {
	line: { min: 100, max: 250, step: 5, default: 150 },
	letter: { min: -5, max: 20, step: 1, default: 0 },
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
		spacing: { line: SPACING_LIMITS.line.default, letter: SPACING_LIMITS.letter.default },
		boldFile: true,
		recents: [],
		favorites: [],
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

function cleanPaths(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const paths = value.filter((item): item is string => typeof item === "string" && item !== "");
	return [...new Set(paths)];
}

function cleanRecents(value: unknown): string[] {
	return cleanPaths(value).slice(0, MAX_RECENTS);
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
	const spacingRaw = asRecord(src.spacing);

	const language: Language = src.language === "ko" ? "ko" : "en";
	const pickSize = (nested: unknown, legacy: unknown, fallback: number, min: number, max: number) =>
		boundedNumber(nested !== undefined ? nested : legacy, fallback, min, max);
	const pickSpacing = (key: keyof SpacingSettings) => {
		const limits = SPACING_LIMITS[key];
		return boundedNumber(spacingRaw[key], limits.default, limits.min, limits.max);
	};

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
		spacing: { line: pickSpacing("line"), letter: pickSpacing("letter") },
		boldFile: booleanOr(src.boldFile, defaults.boldFile),
		recents: cleanRecents(src.recents),
		favorites: cleanPaths(src.favorites),
	};
}

export function addRecent(recents: string[], key: string): string[] {
	if (!key) return cleanRecents(recents);
	return cleanRecents([key, ...recents]);
}

export function toggleFavorite(favorites: string[], key: string): string[] {
	return favorites.includes(key) ? favorites.filter((item) => item !== key) : [...favorites, key];
}

/** All selectable CSS weights, ascending. */
export function weightOptions(): number[] {
	const list: number[] = [];
	for (let step = WEIGHT_MIN; step <= WEIGHT_MAX; step += 100) list.push(step);
	return list;
}
