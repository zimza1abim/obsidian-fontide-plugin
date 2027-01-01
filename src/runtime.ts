import { App, Platform } from "obsidian";
import type { FontideSettings } from "./settings";
import { buildStylesheet, FONT_FAMILY } from "./style";

const STYLE_ELEMENT_ID = "fontide-style";
const STYLE_TAG = "style";
const XHTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
const FACE_DESCRIPTORS: FontFaceDescriptors = { weight: "400", style: "normal", display: "swap" };

interface Host {
	face: FontFace | null;
	sheet: CSSStyleSheet | null;
	element: HTMLStyleElement | null;
	css: string;
}

export type ApplyOutcome =
	| { status: "applied" }
	| { status: "stale" }
	| { status: "failed"; reason: "missing" | "load"; detail?: string };

function describeError(err: unknown): string {
	return String(err);
}

/** False once the window is closed; its document then has no defaultView. */
function isLive(doc: Document): boolean {
	return Boolean(doc.head && doc.defaultView && !doc.defaultView.closed);
}

function cssSource(resource: string): string {
	return `url(${JSON.stringify(resource)})`;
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
	private resource = "";
	private revision = 0;
	private disposed = false;

	/** `settingsDocument` is where the settings tab lives: Obsidian can open it in a window of its own. */
	constructor(private app: App, private settingsDocument: () => Document | undefined) {}

	private get vaultFs() {
		const { adapter } = this.app.vault;
		return adapter;
	}

	async apply(settings: FontideSettings): Promise<ApplyOutcome> {
		const revision = ++this.revision;
		if (!settings.enabled || !settings.fontPath) {
			this.css = "";
			if (!settings.fontPath) this.forgetFaces();
			this.paintCss();
			return { status: "applied" };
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

		const resource = vaultFs.getResourcePath(settings.fontPath);
		const source = cssSource(resource);
		let probe: FontFace;
		try {
			probe = new FontFace(FONT_FAMILY, source, FACE_DESCRIPTORS);
			await probe.load();
		} catch (err) {
			return { status: "failed", reason: "load", detail: describeError(err) };
		}
		if (revision !== this.revision || this.disposed) return { status: "stale" };

		this.resource = resource;
		this.css = buildStylesheet(settings);
		this.removeFaces();
		await this.attachAll(revision, source, probe);
		if (revision !== this.revision) return { status: "stale" };
		return { status: "applied" };
	}

	/** Re-renders the rules with the current settings without reloading the face. */
	refresh(settings: FontideSettings): void {
		if (!this.resource) return;
		this.css = settings.enabled && settings.fontPath ? buildStylesheet(settings) : "";
		this.paintCss();
	}

	/** Picks up documents created after the last apply (pop-outs, mobile drawers). */
	sync(): void {
		if (this.disposed) return;
		this.prune();
		if (!this.resource || !this.css) return;
		const revision = this.revision;
		const source = cssSource(this.resource);
		for (const doc of this.gatherDocuments()) {
			if (this.hosts.has(doc)) continue;
			void this.attach(doc, revision, source);
		}
	}

	dispose(): void {
		this.disposed = true;
		this.revision++;
		this.removeFaces();
		for (const host of this.hosts.values()) this.detachCss(host);
		this.hosts.clear();
		this.css = "";
		this.resource = "";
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
			host = { face: null, sheet: null, element: null, css: "" };
			this.hosts.set(doc, host);
		}
		return host;
	}

	private async attachAll(revision: number, source: string, probe: FontFace): Promise<void> {
		for (const doc of this.gatherDocuments()) {
			if (revision !== this.revision) return;
			const host = this.hostFor(doc);
			let face: FontFace | null = null;
			if (doc === document) {
				face = probe;
			} else {
				face = await this.createFace(doc, source);
			}
			if (revision !== this.revision) return;
			host.face = face;
			if (face) doc.fonts.add(face);
			this.writeCss(doc, host);
		}
	}

	private async attach(doc: Document, revision: number, source: string): Promise<void> {
		const host = this.hostFor(doc);
		if (doc !== document) {
			const face = await this.createFace(doc, source);
			if (revision !== this.revision) return;
			host.face = face;
			if (face) doc.fonts.add(face);
		}
		this.writeCss(doc, host);
	}

	private async createFace(doc: Document, source: string): Promise<FontFace | null> {
		const win = doc.defaultView as (Window & { FontFace?: typeof FontFace }) | null;
		const ctor = win?.FontFace;
		if (!ctor) return null;
		try {
			const face = new ctor(FONT_FAMILY, source, FACE_DESCRIPTORS);
			await face.load();
			return face;
		} catch {
			return null;
		}
	}

	private removeFaces(): void {
		for (const [doc, host] of this.hosts) {
			if (host.face) doc.fonts.delete(host.face);
			host.face = null;
		}
	}

	private forgetFaces(): void {
		this.removeFaces();
		this.resource = "";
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
		const text = host.face ? this.css : `${this.fallbackFaceRule()}${this.css}`;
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
	 * through an @font-face rule placed ahead of the rule block.
	 */
	private fallbackFaceRule(): string {
		if (!this.resource) return "";
		return (
			"@font-face {\n" +
			`	font-family: "${FONT_FAMILY}";\n` +
			`	src: url(${JSON.stringify(this.resource)});\n` +
			"	font-weight: 400;\n" +
			"	font-style: normal;\n" +
			"	font-display: swap;\n" +
			"}\n"
		);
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
