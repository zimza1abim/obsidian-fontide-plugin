export const FONT_SUFFIXES = "ttf otf woff woff2".split(" ");
export const MAX_SEARCH_RESULTS = 1000;
type FontLocationList = string[];

const SUFFIX_SET = new Set(FONT_SUFFIXES);

const WEIGHT_WORDS: { [word: string]: number } = {
	thin: 100,
	hairline: 100,
	extralight: 200,
	ultralight: 200,
	light: 300,
	regular: 400,
	normal: 400,
	book: 400,
	medium: 500,
	semibold: 600,
	demibold: 600,
	bold: 700,
	extrabold: 800,
	ultrabold: 800,
	black: 900,
	heavy: 900,
	얇게: 100,
	아주얇게: 200,
	가는: 300,
	조금얇게: 300,
	보통: 400,
	중간: 500,
	조금굵게: 600,
	굵게: 700,
	더굵게: 800,
	아주굵게: 800,
	가장굵게: 900,
	매우굵게: 900,
};

const KOREAN_WEIGHT_SUFFIXES = Object.keys(WEIGHT_WORDS)
	.filter((word) => /[가-힣]/.test(word))
	.sort((left, right) => right.length - left.length);

const WEIGHT_LABELS: { [value: number]: string } = {
	100: "Thin",
	200: "ExtraLight",
	300: "Light",
	400: "Regular",
	500: "Medium",
	600: "SemiBold",
	700: "Bold",
	800: "ExtraBold",
	900: "Black",
};

export interface FontEntry {
	path: string;
	fileName: string;
	family: string;
	weight: number;
	italic: boolean;
	label: string;
}

export function fileNameOf(key: string): string {
	const slash = Math.max(key.lastIndexOf("/"), key.lastIndexOf("\\"));
	return slash < 0 ? key : key.slice(slash + 1);
}

export function folderOf(key: string): string {
	const normalized = key.split("\\").join("/");
	const slash = normalized.lastIndexOf("/");
	return slash <= 0 ? "" : normalized.slice(0, slash);
}

export function extensionOf(name: string): string {
	const dot = name.lastIndexOf(".");
	return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
}

export function isFontFileName(name: string): boolean {
	if (!name) return false;
	return !name.startsWith(".") && SUFFIX_SET.has(extensionOf(name));
}

export function isFontPath(key: string): boolean {
	return isFontFileName(fileNameOf(key));
}

export function weightLabel(weight: number): string {
	return WEIGHT_LABELS[weight] ?? `W${weight}`;
}

function stripStyleSuffix(token: string): { weight?: number; italic: boolean } | null {
	const lower = token.toLowerCase();
	if (lower === "italic" || lower === "oblique") return { italic: true };
	if (lower in WEIGHT_WORDS) return { weight: WEIGHT_WORDS[lower], italic: false };
	if (/^[1-9]00$/.test(lower)) return { weight: Number(lower), italic: false };
	const combined = /^(.*?)(italic|oblique)$/.exec(lower);
	if (combined) {
		const head = combined[1];
		if (head === "") return { italic: true };
		if (head in WEIGHT_WORDS) return { weight: WEIGHT_WORDS[head], italic: true };
		if (/^[1-9]00$/.test(head)) return { weight: Number(head), italic: true };
	}
	return null;
}

function splitAttachedKoreanWeight(token: string): { weight: number; rest: string } | null {
	for (const word of KOREAN_WEIGHT_SUFFIXES) {
		if (token.length > word.length && token.endsWith(word)) {
			return { weight: WEIGHT_WORDS[word], rest: token.slice(0, token.length - word.length) };
		}
	}
	return null;
}

/**
 * Reads the family, weight and slant from a file name by scanning its
 * trailing tokens from right to left: every recognized style suffix is
 * consumed, whatever remains belongs to the family name. A Korean weight
 * word may be attached directly to the family (나눔고딕굵게).
 */
function stripExtension(name: string): string {
	const dot = name.lastIndexOf(".");
	return dot > 0 ? name.slice(0, dot) : name;
}

export function classifyFont(key: string): FontEntry {
	const fileName = fileNameOf(key);
	const stem = stripExtension(fileName);
	const tokens = stem.split(/[ _-]+/).filter(Boolean);
	let end = tokens.length;
	let weightValue: number | undefined;
	let slanted = false;

	while (end > 0) {
		const token = tokens[end - 1];
		const suffix = stripStyleSuffix(token);
		if (suffix) {
			if (suffix.weight !== undefined && weightValue === undefined) weightValue = suffix.weight;
			if (suffix.italic) slanted = true;
			end--;
			continue;
		}
		const attached = splitAttachedKoreanWeight(token);
		if (attached) {
			if (weightValue === undefined) weightValue = attached.weight;
			tokens[end - 1] = attached.rest;
		}
		break;
	}

	const typeface = tokens.slice(0, end).join(" ") || stem || fileName;
	const resolved = weightValue ?? 400;
	const caption = `${typeface} ${weightLabel(resolved)}${slanted ? " Italic" : ""}`;
	return {
		path: key,
		fileName,
		family: typeface,
		weight: resolved,
		italic: slanted,
		label: caption,
	};
}

export interface FolderReader {
	exists(path: string): Promise<boolean>;
	list(path: string): Promise<{ files: string[] }>;
}

/** Folders scanned for fonts, in priority order, without duplicates. */
export function scanFolders(configDir: string, configuredFolder: string): string[] {
	const roots: string[] = [];
	const add = (value: string) => {
		const cleaned = value.trim().split("\\").join("/").replace(/^[/]+/, "").replace(/[/]+$/, "");
		if (cleaned && !roots.includes(cleaned)) roots.push(cleaned);
	};
	add(configuredFolder);
	add("fonts");
	add(`${configDir}/fonts`);
	return roots;
}

function compareText(a: string, b: string): number {
	const left = a.toLowerCase();
	const right = b.toLowerCase();
	if (left < right) return -1;
	if (left > right) return 1;
	return a < b ? -1 : a > b ? 1 : 0;
}

/** Collects every font file across the scanned folders, sorted and deduplicated. */
export async function collectFontPaths(
	reader: FolderReader,
	configDir: string,
	configuredFolder: string
): Promise<FontLocationList> {
	const found = new Set<string>([]);
	for (const root of scanFolders(configDir, configuredFolder)) {
		try {
			if (!(await reader.exists(root))) continue;
			const folderView = await reader.list(root);
			for (const item of folderView.files) {
				if (isFontPath(item)) found.add(item);
			}
		} catch (err) {
			console.warn(`Fontide: could not scan ${root}`, err);
		}
	}
	return [...found].sort(compareText);
}

/** Case-insensitive, all-terms search capped at MAX_SEARCH_RESULTS. */
export function filterFontEntries(entries: FontEntry[], query: string): FontEntry[] {
	const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
	const matched =
		terms.length === 0
			? entries
			: entries.filter((entry) => {
					const haystack = `${entry.path} ${entry.family} ${entry.label}`.toLowerCase();
					return terms.every((term) => haystack.includes(term));
				});
	return matched.slice(0, MAX_SEARCH_RESULTS);
}

export function describeFonts(locations: string[]): FontEntry[] {
	return locations.map((path) => classifyFont(path));
}
