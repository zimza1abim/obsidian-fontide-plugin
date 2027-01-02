import { FontideSettings, normalizeSettings, SPACING_LIMITS } from "./settings";

export const FONT_FAMILY = "FontidePrimary";

/** Family stack used for every role: the applied face first, then emoji and system fallbacks. */
export const FONT_STACK = `"${FONT_FAMILY}", "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;

const ICON_GUARD =
	":not(.codicon):not(.fa):not(.fas):not(.far):not(.fab):not(.material-icons):not(.material-symbols-outlined)";

/** Font picker rows show their own font, so the global family must not reach them. */
const PREVIEW_GUARD = ":not(.fontide-picker-name)";

/**
 * Heading sizes between the title size (H1) and the body size (H6).
 * Steps follow a geometric progression so each level keeps a similar ratio
 * to the next, and every heading stays at least as large as body text.
 */
export function headingScale(bodySize: number, titleSize: number): Record<"h1" | "h2" | "h3" | "h4" | "h5" | "h6", number> {
	const body = Math.max(1, Math.round(bodySize));
	const title = Math.max(1, Math.round(titleSize));
	const top = Math.max(body, title);
	const stepRatio = top === body ? 1 : Math.pow(body / top, 1 / 5);
	const sizes = { h1: 0, h2: 0, h3: 0, h4: 0, h5: 0, h6: 0 };
	for (let level = 1; level <= 6; level++) {
		const scaled = Math.round(top * Math.pow(stepRatio, level - 1));
		sizes[`h${level}` as keyof typeof sizes] = Math.max(body, scaled);
	}
	return sizes;
}

/** CSS `font-synthesis` value for the two synthesis toggles. */
export function synthesisValue(settings: FontideSettings): string {
	const keys: string[] = [];
	if (settings.synthesis.bold) keys.push("weight");
	if (settings.synthesis.italic) keys.push("style");
	return keys.length === 0 ? "none" : keys.join(" ");
}

/** Computes every CSS custom property the theme reads, as a plain token map. */
export function typographyTokens(raw: unknown): Record<string, string> {
	const s = normalizeSettings(raw);
	const headings = headingScale(s.sizes.body, s.sizes.title);
	const menu = s.sizes.menu;
	const tokens: { [prop: string]: string } = {
		"--font-interface-override": FONT_STACK,
		"--font-text-override": FONT_STACK,
		"--font-monospace-override": FONT_STACK,
		"--font-interface": FONT_STACK,
		"--font-text": FONT_STACK,
		"--font-monospace": FONT_STACK,
		"--font-default": FONT_STACK,
		"--default-font": FONT_STACK,
		"--font-monospace-default": FONT_STACK,
		"--font-family-editor": FONT_STACK,
		"--font-family-preview": FONT_STACK,
		"--font-family-vault": FONT_STACK,
		"--font-family-folder-file-title": FONT_STACK,
		"--font-text-size": `${s.sizes.body}px`,
		"--font-ui-smaller": `${Math.max(10, menu - 2)}px`,
		"--font-ui-small": `${menu}px`,
		"--font-ui-medium": `${menu}px`,
		"--font-ui-large": `${menu + 2}px`,
		"--nav-item-size": `${menu}px`,
		"--inline-title-size": `${s.sizes.title}px`,
		"--h1-size": `${headings.h1}px`,
		"--h2-size": `${headings.h2}px`,
		"--h3-size": `${headings.h3}px`,
		"--h4-size": `${headings.h4}px`,
		"--h5-size": `${headings.h5}px`,
		"--h6-size": `${headings.h6}px`,
		"--font-normal": String(s.weights.base),
		"--font-bold": String(s.weights.bold),
	};
	return tokens;
}

function declarationBlock(selector: string, blocks: string[][]): string {
	return `${selector} {\n${blocks.map((lines) => lines.join("\n")).join("\n")}\n}`;
}

/**
 * Stylesheet text for the active font. The @font-face itself is registered
 * through the FontFace API per window, so this sheet holds only variables and
 * selectors and never embeds the font bytes.
 */
export function buildStylesheet(raw: unknown): string {
	const settings = normalizeSettings(raw);
	const tokens = typographyTokens(settings);
	const tokenLines = Object.keys(tokens).map((name) => `\t${name}: ${tokens[name]} !important;`);

	const root = declarationBlock(":root,\nbody", [
		tokenLines,
		["\tfont-size: var(--font-ui-small) !important;", "\tfont-weight: var(--font-normal);"],
	]);

	// Set per element: an em value inherited from body would stay at body's size.
	const letterSpacing =
		settings.spacing.letter === SPACING_LIMITS.letter.default
			? []
			: [`\tletter-spacing: ${settings.spacing.letter / 100}em !important;`];
	const lineHeight =
		settings.spacing.line === SPACING_LIMITS.line.default
			? []
			: [
					declarationBlock(".markdown-source-view,\n.markdown-preview-view,\n.markdown-rendered", [
						[`\t--line-height-normal: ${settings.spacing.line / 100} !important;`],
					]),
				];

	const textFace = declarationBlock(
		`body,\nbody :not(svg):not(svg *)${ICON_GUARD}${PREVIEW_GUARD}`,
		[
			[`\tfont-family: ${FONT_STACK} !important;`, `\tfont-synthesis: ${synthesisValue(settings)} !important;`],
			["\tfont-variant-emoji: normal !important;", ...letterSpacing],
		]
	);

	const baseWeight = declarationBlock(
		"body,\ninput,\nbutton,\nselect,\ntextarea,\n.nav-file-title,\n.nav-file-title-content,\n.nav-folder-title,\n.nav-folder-title-content",
		[["\tfont-weight: var(--font-normal) !important;"]]
	);

	const noteSizes = declarationBlock(
		".markdown-source-view,\n.markdown-preview-view,\n.markdown-rendered,\n.cm-editor,\n.cm-content,\n.markdown-rendered p,\n.markdown-rendered li,\n.markdown-rendered blockquote,\n.metadata-container,\n.metadata-property,\n.markdown-rendered code,\n.markdown-rendered pre,\n.cm-inline-code,\n.HyperMD-codeblock",
		[["\tfont-size: var(--font-text-size) !important;"]]
	);

	const titles = declarationBlock(".inline-title,\n.view-header-title", [
		["\tfont-size: var(--inline-title-size) !important;"],
	]);

	const headingRules: string[] = [];
	for (let level = 1; level <= 6; level++) {
		headingRules.push(
			`\t.markdown-rendered h${level}, .HyperMD-header-${level} { font-size: var(--h${level}-size) !important; }`
		);
	}

	const menu = declarationBlock(
		".workspace-drawer,\n.workspace-ribbon,\n.menu,\n.suggestion-container,\n.nav-file-title,\n.nav-file-title-content,\n.nav-folder-title,\n.nav-folder-title-content,\n.workspace-drawer .tree-item,\n.setting-item-name:not(.fontide-card > .setting-item-heading *),\n.setting-item-description,\n.vertical-tab-nav-item",
		[["\tfont-size: var(--font-ui-small) !important;"]]
	);

	const bold = declarationBlock(
		"strong,\nb,\n.cm-strong,\n.markdown-rendered strong,\n.markdown-rendered b",
		[["\tfont-weight: var(--font-bold) !important;", "\t-webkit-text-stroke-width: 0 !important;"]]
	);

	const italicRule = declarationBlock(`em,\ni${ICON_GUARD},\n.cm-em`, [
		["	font-style: italic !important;"],
	]);

	return [
		"/* Fontide: generated styles for the current settings. */",
		root,
		textFace,
		baseWeight,
		noteSizes,
		...lineHeight,
		titles,
		headingRules.join("\n"),
		menu,
		bold,
		italicRule,
		"",
	].join("\n\n");
}
