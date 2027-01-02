import { App, setIcon, SuggestModal } from "obsidian";
import { favoritesFirst, filterFontEntries, FontEntry } from "./catalog";
import type { MessageKey } from "./i18n";

interface PeekRecord {
	face: FontFace;
	className: string;
	/** False when the file cannot be read as a font. */
	readable: Promise<boolean>;
}

interface Row {
	entry: FontEntry;
	title: HTMLElement;
	path: HTMLElement;
	star: HTMLElement;
}

type PreviewWindow = Window & {
	CSSStyleSheet?: typeof CSSStyleSheet;
	FontFace?: typeof FontFace;
	IntersectionObserver?: typeof IntersectionObserver;
};

export interface FontPickerOptions {
	entries: FontEntry[];
	favorites: () => string[];
	text: (key: MessageKey) => string;
	resourceFor: (path: string) => string;
	choose: (entry: FontEntry) => void;
	toggleFavorite: (path: string) => void;
}

/**
 * Font chooser with live preview: each row renders the font name in that
 * font file. Faces are registered lazily as rows appear and removed when the
 * dialog closes.
 */
export class FontPickerModal extends SuggestModal<FontEntry> {
	private previews = new Map<string, PeekRecord>();
	private previewCss = "";
	private sheet: CSSStyleSheet | null = null;
	private counter = 0;
	private rows = new WeakMap<Element, Row>();
	private observer: IntersectionObserver | null = null;

	constructor(app: App, private options: FontPickerOptions) {
		super(app);
		const { text } = options;
		this.setPlaceholder(text("pickerPlaceholder"));
		this.emptyStateText = text("pickerEmpty");
		this.limit = 1000;
		this.setInstructions([
			{ command: "↵", purpose: text("pickerUse") },
			{ command: "Ctrl/⌘ D", purpose: text("pickerFavorite") },
		]);
		this.scope.register(["Mod"], "D", () => {
			const selected = this.resultContainerEl.querySelector(".is-selected");
			const row = selected && this.rows.get(selected);
			if (row) this.toggleFavorite(row);
			return false;
		});
	}

	getSuggestions(query: string): FontEntry[] {
		return favoritesFirst(filterFontEntries(this.options.entries, query), this.options.favorites());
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
					if (row) void this.showPreview(row);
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
		const main = el.createDiv({ cls: "fontide-picker-main" });
		const title = main.createDiv({ cls: "fontide-picker-name", text: entry.label });
		const parentPath = entry.path.slice(0, Math.max(0, entry.path.length - entry.fileName.length));
		const path = main.createDiv({
			cls: "fontide-picker-path",
			text: parentPath.replace(/\/$/, "") || entry.fileName,
		});
		const star = el.createEl("button", { cls: "fontide-picker-star", attr: { type: "button", tabindex: "-1" } });
		setIcon(star, "star");
		const row: Row = { entry, title, path, star };
		this.syncStar(row);
		star.addEventListener("click", (evt) => {
			// Keep the click from also choosing the row.
			evt.preventDefault();
			evt.stopPropagation();
			this.toggleFavorite(row);
		});
		this.rows.set(el, row);
		this.observer?.observe(el);
	}

	onChooseSuggestion(entry: FontEntry, evt: MouseEvent | KeyboardEvent): void {
		void evt;
		this.options.choose(entry);
	}

	/** The row stays where it is, so the list does not jump; the order updates when it is next drawn. */
	private toggleFavorite(row: Row): void {
		this.options.toggleFavorite(row.entry.path);
		this.syncStar(row);
	}

	private syncStar({ entry, star }: Row): void {
		const on = this.options.favorites().includes(entry.path);
		star.toggleClass("is-on", on);
		star.setAttribute("aria-pressed", String(on));
		star.setAttribute("aria-label", this.options.text(on ? "favoriteRemove" : "favoriteAdd"));
	}

	private async showPreview({ entry, title, path }: Row): Promise<void> {
		const record = this.previewFor(entry);
		if (!record) return;
		title.addClass(record.className);
		if (await record.readable) return;
		title.removeClass(record.className);
		title.addClass("is-unreadable");
		path.setText(this.options.text("pickerUnreadable"));
	}

	private previewFor(entry: FontEntry): PeekRecord | null {
		const existing = this.previews.get(entry.path);
		if (existing) return existing;
		if (!this.sheet) return null;
		const doc = this.modalEl.ownerDocument;
		const win = doc.defaultView as PreviewWindow | null;
		if (!win?.FontFace) return null;
		const index = ++this.counter;
		const peekFamily = `FontidePeek${index}`;
		let face: FontFace;
		try {
			face = new win.FontFace(peekFamily, `url(${JSON.stringify(this.options.resourceFor(entry.path))})`, {
				weight: "400",
				style: "normal",
				display: "swap",
			});
		} catch {
			return null;
		}
		doc.fonts.add(face);
		const className = `fontide-peek-${index}`;
		const readable = face.load().then(
			() => true,
			() => false
		);
		const record: PeekRecord = { face, className, readable };
		this.previews.set(entry.path, record);
		this.previewCss += `.${className} { font-family: "${peekFamily}", "FontidePrimary", sans-serif; }\n`;
		this.sheet.replaceSync(this.previewCss);
		return record;
	}
}
