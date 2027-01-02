import { App, Platform } from "obsidian";
import type { FontideSettings } from "./settings";
import { buildStylesheet, FONT_FAMILY } from "./style";

const STYLE_ELEMENT_ID = "fontide-style";
const STYLE_TAG = "style";
const XHTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const REGULAR_WEIGHT = "400";
/** A range, so every bold weight the settings offer picks the bold file over synthesis. */
const BOLD_WEIGHTS = "600 900";

interface FaceSource {
	resource: string;
	weight: string;
}

interface Host {
	faces: FontFace[];
	sheet: CSSStyleSheet | null;
	element: HTMLStyleElement | null;
	css: string;
}

export type ApplyOutcome =
	| { status: "applied"; bold: boolean }
	| { status: "stale" }
	| { status: "failed"; reason: "missing" | "load"; detail?: string };

function describeError(err: unknown): string {
	return String(err);
}

/** False once the window is closed; its document then has no defaultView. */
function isLive(doc: Document): boolean {
	return Boolean(doc.head && doc.defaultView && !doc.defaultView.closed);
}

function makeFace(ctor: typeof FontFace, { resource, weight }: FaceSource): FontFace {
	return new ctor(FONT_FAMILY, `url(${JSON.stringify(resource)})`, { weight, style: "normal", display: "swap" });
}

/**
 * Applies the selected font to every Obsidian document (main window plus
 * pop-out/sidebar windows). The face is registered per window through the
 * FontFace API and the rules are placed in a per-document constructable
 * stylesheet, falling back to a style element where constructable sheets are
 * unavailable.
 */
export class StyleRuntime {
	private hosts = new Map<Document, Host>();
	private css = "";
	private sources: FaceSource[] = [];
	private revision = 0;
	private disposed = false;

	/** `settingsDocument` is where the settings tab lives: Obsidian can open it in a window of its own. */
	constructor(private app: App, private settingsDocument: () => Document | undefined) {}

	private get vaultFs() {
		const { adapter } = this.app.vault;
		return adapter;
	}

	/** `boldPath` is the family's own bold file; without one the bold is synthesized. */
	async apply(settings: FontideSettings, boldPath = ""): Promise<ApplyOutcome> {
		const revision = ++this.revision;
		if (!settings.enabled || !settings.fontPath) {
			this.css = "";
			if (!settings.fontPath) this.forgetFaces();
			this.paintCss();
			return { status: "applied", bold: false };
		}

		const vaultFs = this.vaultFs;
		let exists = false;
		try {
			exists = await vaultFs.exists(settings.fontPath);
		} catch {
			exists = false;
		}
		if (revision !== this.revision || this.disposed) return { status: "stale" };
		if (!exists) {
			this.css = "";
			this.forgetFaces();
			this.paintCss();
			return { status: "failed", reason: "missing" };
		}

		const sources: FaceSource[] = [
			{ resource: vaultFs.getResourcePath(settings.fontPath), weight: REGULAR_WEIGHT },
		];
		const probes: FontFace[] = [];
		try {
			const regular = makeFace(FontFace, sources[0]);
			probes.push(await regular.load());
		} catch (err) {
			return { status: "failed", reason: "load", detail: describeError(err) };
		}
		if (boldPath) {
			const bold: FaceSource = { resource: vaultFs.getResourcePath(boldPath), weight: BOLD_WEIGHTS };
			try {
				probes.push(await makeFace(FontFace, bold).load());
				sources.push(bold);
			} catch (err) {
				console.warn(`Fontide: could not load ${boldPath}, synthesizing bold`, err);
			}
		}
		if (revision !== this.revision || this.disposed) return { status: "stale" };

		this.sources = sources;
		this.css = buildStylesheet(settings);
		this.removeFaces();
		await this.attachAll(revision, probes);
		if (revision !== this.revision) return { status: "stale" };
		return { status: "applied", bold: sources.length > 1 };
	}

	/** Re-renders the rules with the current settings without reloading the face. */
	refresh(settings: FontideSettings): void {
		if (this.sources.length === 0) return;
		this.css = settings.enabled && settings.fontPath ? buildStylesheet(settings) : "";
		this.paintCss();
	}

	/** Picks up documents created after the last apply (pop-outs, mobile drawers). */
	sync(): void {
		if (this.disposed) return;
		this.prune();
		if (this.sources.length === 0 || !this.css) return;
		const revision = this.revision;
		for (const doc of this.gatherDocuments()) {
			if (this.hosts.has(doc)) continue;
			void this.attach(doc, revision);
		}
	}

	dispose(): void {
		this.disposed = true;
		this.revision++;
		this.removeFaces();
		for (const host of this.hosts.values()) this.detachCss(host);
		this.hosts.clear();
		this.css = "";
		this.sources = [];
	}

	private gatherDocuments(): Document[] {
		const docs = new Set<Document>();
		docs.add(document);
		if (Platform.isMobile === false) {
			this.app.workspace.iterateAllLeaves((leaf) => {
				const doc = leaf.view.containerEl.ownerDocument;
				if (doc?.head) docs.add(doc);
			});
		}
		const settingsDoc = this.settingsDocument();
		if (settingsDoc && isLive(settingsDoc)) docs.add(settingsDoc);
		for (const doc of this.hosts.keys()) {
			if (isLive(doc)) docs.add(doc);
		}
		return [...docs];
	}

	private prune(): void {
		for (const [doc, host] of this.hosts) {
			if (!isLive(doc)) {
				this.detachCss(host);
				this.hosts.delete(doc);
			}
		}
	}

	private hostFor(doc: Document): Host {
		let host = this.hosts.get(doc);
		if (!host) {
			host = { faces: [], sheet: null, element: null, css: "" };
			this.hosts.set(doc, host);
		}
		return host;
	}

	private async attachAll(revision: number, probes: FontFace[]): Promise<void> {
		for (const doc of this.gatherDocuments()) {
			if (revision !== this.revision) return;
			const host = this.hostFor(doc);
			const faces = doc === document ? probes : await this.createFaces(doc);
			if (revision !== this.revision) return;
			host.faces = faces;
			for (const face of faces) doc.fonts.add(face);
			this.writeCss(doc, host);
		}
	}

	private async attach(doc: Document, revision: number): Promise<void> {
		const host = this.hostFor(doc);
		if (doc !== document) {
			const faces = await this.createFaces(doc);
			if (revision !== this.revision) return;
			host.faces = faces;
			for (const face of faces) doc.fonts.add(face);
		}
		this.writeCss(doc, host);
	}

	/** Empty when the window cannot load them, which makes writeCss fall back to @font-face rules. */
	private async createFaces(doc: Document): Promise<FontFace[]> {
		const win = doc.defaultView as (Window & { FontFace?: typeof FontFace }) | null;
		const ctor = win?.FontFace;
		if (!ctor) return [];
		try {
			return await Promise.all(this.sources.map((source) => makeFace(ctor, source).load()));
		} catch {
			return [];
		}
	}

	private removeFaces(): void {
		for (const [doc, host] of this.hosts) {
			for (const face of host.faces) doc.fonts.delete(face);
			host.faces = [];
		}
	}

	private forgetFaces(): void {
		this.removeFaces();
		this.sources = [];
	}

	private paintCss(): void {
		for (const [doc, host] of this.hosts) this.writeCss(doc, host);
	}

	private writeCss(doc: Document, host: Host): void {
		if (!this.css) {
			this.detachCss(host);
			host.css = "";
			return;
		}
		const text = host.faces.length > 0 ? this.css : `${this.fallbackFaceRules()}${this.css}`;
		if (host.css === text && (host.sheet || host.element)) return;
		const rules = this.ensureSheet(doc, host);
		if (rules) {
			try {
				rules.replaceSync(text);
				host.css = text;
				return;
			} catch {
				this.detachCss(host);
			}
		}
		if (!host.element) {
			host.element = this.createStyleElement(doc);
		}
		host.element.textContent = text;
		host.css = text;
	}

	/**
	 * Builds the fallback style element through Obsidian's createEl helper so
	 * it lands in the target window's document (pop-outs and mobile sidebar
	 * documents included). Windows without the helper get a namespace-aware
	 * element created directly in that same document.
	 */
	private createStyleElement(doc: Document): HTMLStyleElement {
		const head = doc.head;
		if (typeof head.createEl === "function") {
			return head.createEl(STYLE_TAG, { attr: { id: STYLE_ELEMENT_ID, "data-fontide": "css" } });
		}
		const element = doc.createElementNS(XHTML_NAMESPACE, STYLE_TAG) as HTMLStyleElement;
		element.id = STYLE_ELEMENT_ID;
		element.setAttribute("data-fontide", "css");
		head.appendChild(element);
		return element;
	}

	/**
	 * A window without a usable FontFace constructor still gets the font
	 * through @font-face rules placed ahead of the rule block.
	 */
	private fallbackFaceRules(): string {
		return this.sources
			.map(
				({ resource, weight }) =>
					"@font-face {\n" +
					`	font-family: "${FONT_FAMILY}";\n` +
					`	src: url(${JSON.stringify(resource)});\n` +
					`	font-weight: ${weight};\n` +
					"	font-style: normal;\n" +
					"	font-display: swap;\n" +
					"}\n"
			)
			.join("");
	}

	private ensureSheet(doc: Document, host: Host): CSSStyleSheet | null {
		if (host.sheet) return host.sheet;
		if (!("adoptedStyleSheets" in doc)) return null;
		const win = doc.defaultView as (Window & { CSSStyleSheet?: typeof CSSStyleSheet }) | null;
		const ctor = win?.CSSStyleSheet;
		if (!ctor) return null;
		try {
			const created = new ctor();
			const adopted = doc.adoptedStyleSheets ?? [];
			doc.adoptedStyleSheets = [...adopted, created];
			host.sheet = created;
			return created;
		} catch {
			return null;
		}
	}

	private detachCss(host: Host): void {
		if (host.sheet) {
			const doc = this.docOf(host);
			if (doc && "adoptedStyleSheets" in doc) {
				doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((ruleSheet) => ruleSheet !== host.sheet);
			}
			host.sheet = null;
		}
		if (host.element) {
			host.element.remove();
			host.element = null;
		}
	}

	private docOf(host: Host): Document | null {
		for (const [doc, candidate] of this.hosts) {
			if (candidate === host) return doc;
		}
		return null;
	}
}
