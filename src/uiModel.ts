import type { FontideSettings } from "./settings";

/** Percentage of a range input, rounded and clamped to 0–100 for the track fill. */
export function sliderFill(value: number, min: number, max: number): number {
	if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) return 0;
	const ratio = (value - min) / (max - min);
	return Math.round(Math.min(1, Math.max(0, ratio)) * 100);
}

/** Status line for the hero card: active summary, off, or no font. */
export function statusLine(
	config: FontideSettings,
	text: (key: "statusActive" | "statusOff" | "statusNoFont", params?: Record<string, string>) => string
): string {
	if (!config.enabled) return text("statusOff");
	if (!config.fontPath) return text("statusNoFont");
	return text("statusActive", { size: String(config.sizes.body), weight: String(config.weights.base) });
}
