import { App, SuggestModal } from "obsidian";
import { filterFontEntries, FontEntry } from "./catalog";

interface PeekRecord {
	face: FontFace;
	className: string;
}

function fontSet(doc: Document): { add?: (face: FontFace) => unknown; delete?: (face: FontFace) => unknown } {
	return doc.fonts as unknown as { add?: (face: FontFace) => unknown; delete?: (face: FontFace) => unknown };
}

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
		void super.onOpen();
		const doc = this.modalEl.ownerDocument;
		const win = doc.defaultView as (Window & { CSSStyleSheet?: typeof CSSStyleSheet }) | null;
		const ctor = win?.CSSStyleSheet;
		if (!ctor) return;
		try {
			this.sheet = new ctor();
			doc.adoptedStyleSheets = [...(doc.adoptedStyleSheets ?? []), this.sheet];
		} catch {
			this.sheet = null;
		}
	}

	onClose(): void {
		const doc = this.modalEl.ownerDocument;
		if (this.sheet) {
			doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((candidate) => candidate !== this.sheet);
			this.sheet = null;
		}
		for (const record of this.previews.values()) fontSet(doc).delete?.(record.face);
		this.previews.clear();
		this.previewCss = "";
		super.onClose();
	}

	renderSuggestion(entry: FontEntry, el: HTMLElement): void {
		el.addClass("fontide-picker-item");
		const title = el.createDiv({ cls: "fontide-picker-name", text: entry.label });
		const className = this.previewClass(entry);
		if (className) title.addClass(className);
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
		const index = ++this.counter;
		const peekFamily = `FontidePeek${index}`;
		let face: FontFace;
		try {
			face = new FontFace(peekFamily, `url(${JSON.stringify(this.resourceFor(entry.path))})`, {
				weight: "400",
				style: "normal",
				display: "swap",
			});
		} catch {
			return null;
		}
		fontSet(doc).add?.(face);
		const className = `fontide-peek-${index}`;
		this.previews.set(entry.path, { face, className });
		this.previewCss += `.${className} { font-family: "${peekFamily}", "FontidePrimary", sans-serif; }\n`;
		this.sheet.replaceSync(this.previewCss);
		return className;
	}
}
