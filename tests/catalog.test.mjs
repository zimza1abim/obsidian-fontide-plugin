import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./load.mjs";

const {
	isFontFileName,
	isFontPath,
	extensionOf,
	fileNameOf,
	folderOf,
	weightLabel,
	classifyFont,
	scanFolders,
	collectFontPaths,
	filterFontEntries,
	findBoldFile,
	MAX_SEARCH_RESULTS,
} = await loadModule("../src/catalog.ts");

test("font file filter accepts supported extensions and rejects everything else", () => {
	for (const name of ["a.ttf", "B.OTF", "c.woff", "d.WOFF2"]) assert.equal(isFontFileName(name), true, name);
	for (const name of [".hidden.ttf", "notes.txt", "font.ttf.bak", "ttf", "font", "", "font.ttf/", ".ttf"]) {
		assert.equal(isFontFileName(name), false, name);
	}
	assert.equal(extensionOf("Font.WOFF2"), "woff2");
	assert.equal(extensionOf("noext"), "");
	assert.equal(isFontPath("fonts/ok.ttf"), true);
	assert.equal(isFontPath("fonts/readme.md"), false);
	assert.equal(fileNameOf("a/b/c.ttf"), "c.ttf");
	assert.equal(folderOf("a/b/c.ttf"), "a/b");
});

test("trailing style tokens are stripped from right to left to form the family", () => {
	const boldItalic = classifyFont("fonts/OpenSans-BoldItalic.ttf");
	assert.equal(boldItalic.family, "OpenSans");
	assert.equal(boldItalic.weight, 700);
	assert.equal(boldItalic.italic, true);
	assert.equal(boldItalic.label, "OpenSans Bold Italic");

	const numeric = classifyFont("Pretendard-600.otf");
	assert.equal(numeric.family, "Pretendard");
	assert.equal(numeric.weight, 600);
	assert.equal(numeric.italic, false);

	const spaced = classifyFont("fonts/Maru Buri Regular.woff2");
	assert.equal(spaced.family, "Maru Buri");
	assert.equal(spaced.weight, 400);
	assert.equal(spaced.label, "Maru Buri Regular");

	const plain = classifyFont("NanumGothic.ttf");
	assert.equal(plain.family, "NanumGothic");
	assert.equal(plain.weight, 400);
	assert.equal(plain.italic, false);
	assert.equal(plain.label, "NanumGothic Regular");

	const multiple = classifyFont("Inter_ExtraLight_Italic.otf");
	assert.equal(multiple.family, "Inter");
	assert.equal(multiple.weight, 200);
	assert.equal(multiple.italic, true);
});

test("weight labels cover the standard scale and unknown numbers", () => {
	assert.equal(weightLabel(100), "Thin");
	assert.equal(weightLabel(400), "Regular");
	assert.equal(weightLabel(700), "Bold");
	assert.equal(weightLabel(900), "Black");
	assert.equal(weightLabel(650), "W650");
});

test("Korean weight words work both separated and attached to the family name", () => {
	const expected = [
		["fonts/나눔고딕얇게.ttf", 100],
		["fonts/나눔고딕가는.ttf", 300],
		["fonts/나눔고딕보통.ttf", 400],
		["fonts/나눔고딕중간.ttf", 500],
		["fonts/나눔고딕굵게.ttf", 700],
		["fonts/나눔고딕더굵게.ttf", 800],
		["fonts/나눔고딕가장굵게.ttf", 900],
	];
	for (const [file, weight] of expected) {
		const entry = classifyFont(file);
		assert.equal(entry.family, "나눔고딕", file);
		assert.equal(entry.weight, weight, file);
		assert.equal(entry.label, `나눔고딕 ${weightLabel(weight)}`, file);
	}
	const spaced = classifyFont("fonts/나눔고딕 더굵게.otf");
	assert.equal(spaced.family, "나눔고딕");
	assert.equal(spaced.weight, 800);
	assert.equal(spaced.label, "나눔고딕 ExtraBold");
	const plain = classifyFont("fonts/본고딕.ttf");
	assert.equal(plain.family, "본고딕");
	assert.equal(plain.weight, 400);
	assert.equal(plain.label, "본고딕 Regular");
});

test("the longest Korean weight suffix wins when suffixes overlap", () => {
	const extra = classifyFont("fonts/본명조더굵게.otf");
	assert.equal(extra.family, "본명조");
	assert.equal(extra.weight, 800);
	const black = classifyFont("fonts/본명조가장굵게.otf");
	assert.equal(black.family, "본명조");
	assert.equal(black.weight, 900);
	const semibold = classifyFont("fonts/본명조조금굵게.otf");
	assert.equal(semibold.family, "본명조");
	assert.equal(semibold.weight, 600);
});

test("scan folders are deduplicated and ordered configured first", () => {
	assert.deepEqual(scanFolders(".obsidian", " /Assets/Fonts "), ["Assets/Fonts", "fonts", ".obsidian/fonts"]);
	assert.deepEqual(scanFolders(".obsidian", ""), ["fonts", ".obsidian/fonts"]);
	assert.deepEqual(scanFolders(".obsidian", "fonts"), ["fonts", ".obsidian/fonts"]);
});

test("collectFontPaths merges folders, filters and sorts deterministically", async () => {
	const folders = {
		"my-fonts": ["my-fonts/Zeta.ttf", "my-fonts/alpha.otf", "my-fonts/readme.md", "my-fonts/.hidden.ttf"],
		fonts: ["fonts/alpha.otf", "fonts/beta.woff2"],
	};
	const reader = {
		async exists(path) {
			return path in folders;
		},
		async list(path) {
			return { files: folders[path] };
		},
	};
	const paths = await collectFontPaths(reader, ".obsidian", "my-fonts");
	assert.deepEqual(paths, [
		"fonts/alpha.otf",
		"fonts/beta.woff2",
		"my-fonts/alpha.otf",
		"my-fonts/Zeta.ttf",
	]);
});

test("collectFontPaths keeps going when one folder fails to list", async () => {
	const reader = {
		async exists() {
			return true;
		},
		async list(path) {
			if (path === "fonts") throw new Error("boom");
			return { files: ["cfg/fonts/ok.ttf"] };
		},
	};
	const paths = await collectFontPaths(reader, "cfg", "");
	assert.deepEqual(paths, ["cfg/fonts/ok.ttf"]);
});

test("search is case-insensitive, all-term AND, and capped at 1,000 results", () => {
	const entries = [
		classifyFont("fonts/Open Sans Bold.ttf"),
		classifyFont("fonts/Open Sans Regular.ttf"),
		classifyFont("notes/Mono.otf"),
	];
	assert.equal(filterFontEntries(entries, "").length, 3);
	assert.deepEqual(
		filterFontEntries(entries, "OPEN bold").map((e) => e.fileName),
		["Open Sans Bold.ttf"]
	);
	assert.deepEqual(
		filterFontEntries(entries, "notes mono").map((e) => e.fileName),
		["Mono.otf"]
	);
	assert.equal(filterFontEntries(entries, "missing").length, 0);

	const many = Array.from({ length: MAX_SEARCH_RESULTS + 50 }, (_, i) => classifyFont(`fonts/F${i}.ttf`));
	assert.equal(filterFontEntries(many, "").length, MAX_SEARCH_RESULTS);
});

test("weight words attached to the family are read in English and in Korean loanwords", () => {
	const expected = [
		["NanumGothicBold.ttf", "NanumGothic", 700, false],
		["NanumGothicExtraBold.ttf", "NanumGothic", 800, false],
		["OpenSansSemiBoldItalic.ttf", "OpenSans", 600, true],
		["나눔고딕Light.ttf", "나눔고딕", 300, false],
		["나눔고딕볼드.ttf", "나눔고딕", 700, false],
		["나눔고딕엑스트라볼드.ttf", "나눔고딕", 800, false],
		["나눔고딕미디움.ttf", "나눔고딕", 500, false],
		["Bold.ttf", "Bold", 700, false],
		["Kobold.ttf", "Kobold", 400, false],
	];
	for (const [file, family, weight, italic] of expected) {
		const entry = classifyFont(file);
		assert.deepEqual([entry.family, entry.weight, entry.italic], [family, weight, italic], file);
	}
});

test("the bold file is the same family and slant, closest to the wanted weight", () => {
	const files = [
		"fonts/Maru-Regular.ttf", "fonts/Maru-SemiBold.ttf", "fonts/Maru-Bold.ttf", "fonts/Maru-Black.ttf",
		"fonts/Maru-BoldItalic.ttf", "other/Maru-Bold.ttf", "fonts/Maru Buri-Bold.ttf", "fonts/Solo.ttf",
	];
	assert.equal(findBoldFile(files, "fonts/Maru-Regular.ttf", 700), "fonts/Maru-Bold.ttf");
	assert.equal(findBoldFile(files, "other/Maru-Light.ttf", 700), "other/Maru-Bold.ttf");
	assert.equal(findBoldFile(files, "fonts/Maru-Regular.ttf", 900), "fonts/Maru-Black.ttf");
	assert.equal(findBoldFile(files, "fonts/Solo.ttf", 700), "");
	assert.equal(findBoldFile(files, "fonts/Maru-Bold.ttf", 900), "");
	assert.equal(findBoldFile(files, "fonts/Maru-Regular.ttf", 400), "");
});

test("subfolders are scanned, hidden ones are skipped, and folder loops end", async () => {
	const tree = {
		fonts: { files: ["fonts/a.ttf"], folders: ["fonts/serif", "fonts/.trash", "fonts/loop"] },
		"fonts/serif": { files: ["fonts/serif/b.otf"], folders: [] },
		"fonts/.trash": { files: ["fonts/.trash/gone.ttf"], folders: [] },
	};
	let lists = 0;
	const reader = {
		exists: async (path) => path === "fonts",
		async list(path) {
			lists++;
			return tree[path] ?? { files: [], folders: [`${path}/loop`] };
		},
	};
	assert.deepEqual(await collectFontPaths(reader, "cfg", ""), ["fonts/a.ttf", "fonts/serif/b.otf"]);
	assert.ok(lists < 12);
});
