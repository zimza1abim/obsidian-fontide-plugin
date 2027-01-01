import { App, SuggestModal } from "obsidian";
import { filterFontEntries, FontEntry } from "./catalog";

interface PeekRecord {
	face: FontFace;
	className: string;
}

type PreviewWindow = Window & {
	CSSStyleSheet?: typeof CSSStyleSheet;
	FontFace?: typeof FontFace;
	IntersectionObserver?: typeof IntersectionObserver;
};

/**
 * Font chooser with live preview: each row renders the font name in that
 * font file. Faces are registered lazily as rows appear and removed when the
 * dialog closes.
 */
export class FontPickerModal extends SuggestModal<FontEntry> {
	private entries: FontEntry[];
	private previews = new Map<string, PeekRecord>();
	private previewCss = "";
	private sheet: CSSStyleSheet | null = null;
	private counter = 0;
	private rows = new WeakMap<Element, { entry: FontEntry; title: HTMLElement }>();
	private observer: IntersectionObserver | null = null;

	constructor(
		app: App,
		entries: FontEntry[],
		placeholder: string,
		emptyText: string,
		private resourceFor: (path: string) => string,
		private choose: (entry: FontEntry) => void
	) {
		super(app);
		this.entries = entries;
		this.setPlaceholder(placeholder);
		this.emptyStateText = emptyText;
		this.limit = 1000;
	}

	getSuggestions(query: string): FontEntry[] {
		return filterFontEntries(this.entries, query);
	}

	onOpen(): void {
		// super.onOpen() draws the first rows, so the previews must be ready by then.
		this.preparePreviews();
		void super.onOpen();
	}

	private preparePreviews(): void {
		const doc = this.modalEl.ownerDocument;
		const win = doc.defaultView as PreviewWindow | null;
		if (!win?.CSSStyleSheet || !win.IntersectionObserver) return;
		try {
			this.sheet = new win.CSSStyleSheet();
			doc.adoptedStyleSheets = [...(doc.adoptedStyleSheets ?? []), this.sheet];
		} catch {
			this.sheet = null;
			return;
		}
		// Load a font file only once its row scrolls into view.
		this.observer = new win.IntersectionObserver(
			(changes, observer) => {
				for (const change of changes) {
					if (!change.isIntersecting) continue;
					observer.unobserve(change.target);
					const row = this.rows.get(change.target);
					const className = row && this.previewClass(row.entry);
					if (className) row.title.addClass(className);
				}
			},
			{ root: this.resultContainerEl }
		);
	}

	onClose(): void {
		const doc = this.modalEl.ownerDocument;
		this.observer?.disconnect();
		this.observer = null;
		if (this.sheet) {
			doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((candidate) => candidate !== this.sheet);
			this.sheet = null;
		}
		for (const record of this.previews.values()) doc.fonts.delete(record.face);
		this.previews.clear();
		this.previewCss = "";
		super.onClose();
	}

	renderSuggestion(entry: FontEntry, el: HTMLElement): void {
		el.addClass("fontide-picker-item");
		const title = el.createDiv({ cls: "fontide-picker-name", text: entry.label });
		this.rows.set(el, { entry, title });
		this.observer?.observe(el);
		const parentPath = entry.path.slice(0, Math.max(0, entry.path.length - entry.fileName.length));
		el.createDiv({ cls: "fontide-picker-path", text: parentPath.replace(/\/$/, "") || entry.fileName });
	}

	onChooseSuggestion(entry: FontEntry, evt: MouseEvent | KeyboardEvent): void {
		void evt;
		this.choose(entry);
	}

	private previewClass(entry: FontEntry): string | null {
		const existing = this.previews.get(entry.path);
		if (existing) return existing.className;
		if (!this.sheet) return null;
		const doc = this.modalEl.ownerDocument;
		const win = doc.defaultView as PreviewWindow | null;
		if (!win?.FontFace) return null;
		const index = ++this.counter;
		const peekFamily = `FontidePeek${index}`;
		let face: FontFace;
		try {
			face = new win.FontFace(peekFamily, `url(${JSON.stringify(this.resourceFor(entry.path))})`, {
				weight: "400",
				style: "normal",
				display: "swap",
			});
		} catch {
			return null;
		}
		doc.fonts.add(face);
		const className = `fontide-peek-${index}`;
		this.previews.set(entry.path, { face, className });
		this.previewCss += `.${className} { font-family: "${peekFamily}", "FontidePrimary", sans-serif; }\n`;
		this.sheet.replaceSync(this.previewCss);
		return className;
	}
}
