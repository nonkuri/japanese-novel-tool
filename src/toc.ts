import { HeadingCache, MarkdownView } from "obsidian";
import type JapaneseNovelToolPlugin from "./main";
import { stripNovelMarkup } from "./parser";

/** 編集やファイルを開いた直後の自動スクロールで目次を出さないための猶予 (ms) */
const AUTO_SCROLL_GRACE = 500;
/** 目次の上でホイールを回しても、直前の本文スクロールの続きとみなす間隔 (ms) */
const SCROLL_CONTINUATION = 300;
/** ホイール操作の手ぶれと、目次へのポインタの移動を区別する距離 (px) */
const POINTER_MOVE_THRESHOLD = 5;
/** ポインタの近くに表示するときの、ポインタとの間隔とペインの端からの余白 (px) */
const POINTER_GAP = 16;
const PANE_MARGIN = 8;

interface Size {
  width: number;
  height: number;
}

/**
 * ポインタの右横（入らなければ左横）を優先し、ペインからはみ出さない位置を返す。
 * 座標はいずれもペインの左上が基準。
 */
export function placeNearPointer(
  pointer: { x: number; y: number },
  pane: Size,
  panel: Size
): { left: number; top: number } {
  const maxLeft = Math.max(PANE_MARGIN, pane.width - panel.width - PANE_MARGIN);
  const maxTop = Math.max(PANE_MARGIN, pane.height - panel.height - PANE_MARGIN);
  const right = pointer.x + POINTER_GAP;
  const left = pointer.x - POINTER_GAP - panel.width;
  // どちらにも入らなければ、広い側の端に寄せて重なりを減らす
  const widerSide = pointer.x < pane.width / 2 ? maxLeft : PANE_MARGIN;
  return {
    left: right <= maxLeft ? right : left >= PANE_MARGIN ? left : widerSide,
    top: Math.min(maxTop, Math.max(PANE_MARGIN, pointer.y - panel.height / 2))
  };
}

/**
 * 表示の先頭が属する見出しの番号を返す。最初の見出しより前なら -1。
 * scroll は小数の行番号。見出しへ移動した直後は 99.9 のようにわずかに手前を指すため、
 * 四捨五入して判定する。1行先まで見ると、連続する見出しで次の見出しを選んでしまう。
 */
export function findCurrentHeadingIndex(headingLines: readonly number[], scroll: number): number {
  const topLine = Math.round(scroll);
  let current = -1;
  for (let index = 0; index < headingLines.length && headingLines[index] <= topLine; index += 1) {
    current = index;
  }
  return current;
}

/** 目次に表示する文字列。ルビはふりがなを省き、リンクや強調の記号を外す。 */
export function formatHeadingLabel(heading: string, enableKakuyomuEmphasis: boolean): string {
  // [[リンク先|表示名]] の区切りがルビの | と解釈されないよう、リンクを先に外す
  const text = heading
    .replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1");
  return stripNovelMarkup(text, enableKakuyomuEmphasis)
    .replace(/(\*\*|__|~~|==|`)(.+?)\1/g, "$2")
    .replace(/\*(.+?)\*/g, "$1")
    .trim();
}

/** スクロール中だけ表示する目次。パネルは1つだけ作り、スクロールしたペインへ移動させる。 */
export class FloatingToc {
  private readonly panel: HTMLElement;
  private view: MarkdownView | null = null;
  private scroller: HTMLElement | null = null;
  private headings: readonly HeadingCache[] | null = null;
  private items: HTMLElement[] = [];
  private currentIndex = -1;
  private hideTimer: number | null = null;
  private updateFrame: number | null = null;
  private lastScrollAt = 0;
  private ignoreScrollUntil = 0;
  private readonly ignoreViewScrollUntil = new WeakMap<MarkdownView, number>();
  private pinned = false;
  private pointer: { x: number; y: number; doc: Document } | null = null;
  /** 最後に本文がスクロールしたときのポインタの位置 */
  private pointerAtScroll: { x: number; y: number } | null = null;
  private readonly lastScrollTops = new WeakMap<HTMLElement, number>();

  constructor(private readonly plugin: JapaneseNovelToolPlugin) {
    this.panel = createDiv({ cls: "jnt-toc", attr: { role: "navigation" } });
    // エディタのフォーカスとカーソル位置を保つ
    this.panel.addEventListener("mousedown", (event) => event.preventDefault());
    this.panel.addEventListener("click", (event) => this.handleClick(event));
    this.panel.addEventListener("wheel", (event) => this.handleWheel(event), { passive: false });
    // 静止したマウスの下に目次が現れただけでは固定せず、実際に動かしたときだけ消さずに残す
    this.panel.addEventListener("pointermove", (event) => {
      if (event.pointerType === "touch") return;
      const origin = this.pointerAtScroll;
      if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < POINTER_MOVE_THRESHOLD) return;
      this.pinned = true;
      this.clearHideTimer();
    });
    this.panel.addEventListener("pointerleave", () => {
      if (!this.pinned) return;
      this.pinned = false;
      this.scheduleHide();
    });
  }

  /** scroll はバブルしないため、ドキュメントのキャプチャ段階でまとめて受け取る。 */
  readonly handleScroll = (event: Event): void => {
    const scroller = event.target as HTMLElement;
    const isEditor = scroller.classList?.contains("cm-scroller");
    if (!isEditor && !scroller.classList?.contains("markdown-preview-view")) return;

    // 横スクロールは無視する。目次が無効の間も位置を覚え、有効に戻した直後の誤判定を防ぐ
    const previousTop = this.lastScrollTops.get(scroller) ?? 0;
    this.lastScrollTops.set(scroller, scroller.scrollTop);
    if (previousTop === scroller.scrollTop || !this.plugin.settings.enableFloatingToc) return;

    // 表のセルや埋め込みノートなど、本文の内側にあるスクロール領域は対象外
    const root = isEditor ? scroller.parentElement : scroller;
    if (root?.parentElement?.closest(".cm-editor, .markdown-preview-view, .markdown-embed")) return;

    const now = Date.now();
    if (now < this.ignoreScrollUntil) return;
    const view = this.findView(scroller);
    if (!view || now < (this.ignoreViewScrollUntil.get(view) ?? 0)) return;

    this.lastScrollAt = now;
    this.pointerAtScroll = this.pointer;
    if (this.view !== view) this.hide();
    this.view = view;
    this.scroller = scroller;
    this.scheduleHide();
    if (this.updateFrame === null) {
      this.updateFrame = window.requestAnimationFrame(() => {
        this.updateFrame = null;
        this.update();
      });
    }
  };

  /** タッチ操作では指の下に目次が出てしまうため、位置を覚えない。 */
  readonly handlePointer = (event: PointerEvent): void => {
    this.pointer = event.pointerType === "touch"
      ? null
      : { x: event.clientX, y: event.clientY, doc: event.currentTarget as Document };
  };

  readonly handlePointerLeave = (): void => {
    this.pointer = null;
  };

  /**
   * 目次を消し、直後に起きる自動スクロール（入力への追従、開いたときやモード切り替え時の
   * 位置の復元）でも表示しない。view を渡すと、そのペインだけを対象にする。
   */
  suppress(view?: MarkdownView): void {
    const until = Date.now() + AUTO_SCROLL_GRACE;
    if (view) {
      this.ignoreViewScrollUntil.set(view, until);
      if (this.view === view) this.hide();
      return;
    }
    this.hide();
    this.ignoreScrollUntil = until;
  }

  hide(): void {
    this.clearHideTimer();
    if (this.updateFrame !== null) {
      window.cancelAnimationFrame(this.updateFrame);
      this.updateFrame = null;
    }
    this.pinned = false;
    this.panel.removeClass("is-visible");
  }

  /** 設定の変更を次の表示に反映する。 */
  reset(): void {
    this.hide();
    this.headings = null;
  }

  destroy(): void {
    this.hide();
    this.panel.parentElement?.removeClass("jnt-toc-host");
    this.panel.remove();
    this.view = null;
    this.scroller = null;
  }

  private findView(scroller: HTMLElement): MarkdownView | null {
    for (const leaf of this.plugin.app.workspace.getLeavesOfType("markdown")) {
      if (leaf.view instanceof MarkdownView && leaf.view.contentEl.contains(scroller)) return leaf.view;
    }
    return null;
  }

  private update(): void {
    const view = this.view;
    const file = view?.file;
    if (!view || !file) return;

    const headings = this.plugin.app.metadataCache.getFileCache(file)?.headings;
    if (!headings || headings.length === 0) {
      this.hide();
      return;
    }

    const host = view.contentEl;
    if (this.panel.parentElement !== host) {
      this.panel.parentElement?.removeClass("jnt-toc-host");
      host.addClass("jnt-toc-host");
      host.appendChild(this.panel);
    }
    if (this.headings !== headings) this.render(headings);

    // 見出しをクリックしやすいよう、表示してから消えるまでは動かさない
    if (!this.panel.hasClass("is-visible")) this.place(host);
    this.setCurrent(findCurrentHeadingIndex(
      headings.map((heading) => heading.position.start.line),
      view.currentMode.getScroll()
    ));
    this.panel.addClass("is-visible");
  }

  private place(host: HTMLElement): void {
    const { floatingTocPosition } = this.plugin.settings;
    this.panel.style.removeProperty("left");
    this.panel.style.removeProperty("top");
    if (floatingTocPosition !== "pointer") {
      this.panel.dataset.position = floatingTocPosition;
      return;
    }

    const rect = host.getBoundingClientRect();
    const pointer = this.pointer;
    if (!pointer || pointer.doc !== host.ownerDocument
      || pointer.x < rect.left || pointer.x > rect.right
      || pointer.y < rect.top || pointer.y > rect.bottom) {
      this.panel.dataset.position = "top-right";
      return;
    }

    this.panel.dataset.position = "pointer";
    const { left, top } = placeNearPointer(
      { x: pointer.x - rect.left, y: pointer.y - rect.top },
      rect,
      { width: this.panel.offsetWidth, height: this.panel.offsetHeight }
    );
    this.panel.style.left = `${left}px`;
    this.panel.style.top = `${top}px`;
  }

  private render(headings: readonly HeadingCache[]): void {
    const minLevel = Math.min(...headings.map((heading) => heading.level));
    this.panel.empty();
    this.headings = headings;
    this.currentIndex = -1;
    this.items = headings.map((heading, index) => {
      const item = this.panel.createDiv({
        cls: "jnt-toc-item",
        text: formatHeadingLabel(heading.heading, this.plugin.settings.enableKakuyomuEmphasis),
        attr: { "data-index": String(index) }
      });
      item.style.setProperty("--jnt-toc-depth", String(heading.level - minLevel));
      return item;
    });
  }

  private setCurrent(index: number): void {
    if (index !== this.currentIndex) {
      const previous = this.items[this.currentIndex];
      previous?.removeClass("is-current");
      previous?.removeAttribute("aria-current");
      const current = this.items[index];
      current?.addClass("is-current");
      current?.setAttribute("aria-current", "true");
      this.currentIndex = index;
    }
    // 目次を自分でスクロールして見ている間は動かさない
    if (this.pinned) return;
    const item = this.items[index];
    this.panel.scrollTop = item
      ? item.offsetTop - (this.panel.clientHeight - item.offsetHeight) / 2
      : 0;
  }

  private handleClick(event: MouseEvent): void {
    const item = (event.target as HTMLElement).closest<HTMLElement>(".jnt-toc-item");
    const heading = this.headings?.[Number(item?.dataset.index)];
    if (!item || !heading) return;
    this.view?.currentMode.applyScroll(heading.position.start.line);
  }

  private handleWheel(event: WheelEvent): void {
    if (!this.scroller || Date.now() - this.lastScrollAt >= SCROLL_CONTINUATION) return;
    // 本文のスクロール中に目次がマウスの下へ現れても、本文のスクロールを途切れさせない
    event.preventDefault();
    const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? 20
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? this.scroller.clientHeight : 1;
    this.scroller.scrollTop += event.deltaY * unit;
  }

  private scheduleHide(): void {
    this.clearHideTimer();
    if (this.pinned) return;
    this.hideTimer = window.setTimeout(() => this.hide(), this.plugin.settings.floatingTocHideDelay * 1000);
  }

  private clearHideTimer(): void {
    if (this.hideTimer === null) return;
    window.clearTimeout(this.hideTimer);
    this.hideTimer = null;
  }
}
