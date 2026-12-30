import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate, WidgetType } from "@codemirror/view";
import { syntaxTree } from "@codemirror/language";
import { RangeSetBuilder } from "@codemirror/state";
import { Editor, MarkdownPostProcessorContext, MarkdownView, Notice, Plugin, TFile } from "obsidian";
import {
  countLineDelta,
  CountOptions,
  countNovelCharacters,
  findMultilineCommentRange,
  formatCount,
  getHeadingAncestorsFromHeadings,
  getHeadingSectionRangeAtOffset,
  getHeadingSections,
  HeadingSection,
  selectionCoversFrontmatter
} from "./count";
import { parseNovelMarkup, removeNovelMarkup, scanNovelMarkup } from "./parser";
import {
  DEFAULT_SETTINGS,
  JapaneseNovelToolSettings,
  JapaneseNovelToolSettingTab,
  PANE_ACCENT_COLORS
} from "./settings";
import { TimestampKind } from "./timestamp";
import { TimestampSuggest } from "./timestampSuggest";
import { FloatingToc } from "./toc";

const ACTIVE_PANE_CLASS = "jnt-active-leaf";

function clampWidth(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export default class JapaneseNovelToolPlugin extends Plugin {
  settings: JapaneseNovelToolSettings;
  private statusBarItem!: HTMLElement;
  private headingSectionCache = new Map<string, { mtime: number; sections: HeadingSection[] }>();
  private characterCountTimer: number | null = null;
  private floatingToc: FloatingToc | null = null;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.applyStyleSettings();
    this.statusBarItem = this.addStatusBarItem();
    this.addSettingTab(new JapaneseNovelToolSettingTab(this.app, this));
    this.registerEditorExtension(this.createHeadingCountExtension());
    this.registerEditorExtension(this.createRubyExtension());
    this.registerEditorExtension(this.createInvisiblesExtension());
    this.registerEditorExtension(this.createSelectionCountExtension());
    this.registerEditorSuggest(new TimestampSuggest(this));
    this.registerFloatingToc();

    this.registerMarkdownPostProcessor((el, ctx) => {
      if (this.settings.enableRubyRendering) {
        renderNovelMarkup(el, this.settings.enableKakuyomuEmphasis);
      }
      if (this.settings.enableIndentation) {
        renderJapaneseIndentation(el, ctx, this.app.workspace.activeEditor?.editor);
      }
      void this.decorateReadingView(el, ctx);
    });

    this.addCommand({
      id: "insert-japanese-novel-ruby",
      name: "Insert ruby",
      editorCallback: (editor) => insertRuby(editor)
    });

    this.addCommand({
      id: "insert-japanese-novel-emphasis",
      name: "Insert emphasis marks",
      editorCallback: (editor) => insertEmphasis(editor, this.settings.emphasisInsertFormat, this.settings.emphasisMark)
    });

    this.addCommand({
      id: "remove-japanese-novel-markup",
      name: "Remove ruby and emphasis marks from selection",
      editorCallback: (editor) => removeMarkupFromSelection(editor, this.settings.enableKakuyomuEmphasis)
    });

    this.addCommand({
      id: "copy-heading-section-with-heading",
      name: "Copy current section (with heading)",
      editorCallback: (editor) => copyHeadingSection(editor, true)
    });

    this.addCommand({
      id: "copy-heading-section-without-heading",
      name: "Copy current section (without heading)",
      editorCallback: (editor) => copyHeadingSection(editor, false)
    });

    // file-open / active-leaf-change ではステータスバーの更新だけで足りる。
    // refreshDisplays(updateOptions による全エディタ拡張の再構成)は設定変更時のみ。
    this.registerEvent(this.app.workspace.on("file-open", () => this.updateCharacterCount()));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => {
      this.updateCharacterCount();
      this.updateActivePaneHighlight();
    }));
    this.registerEvent(this.app.workspace.on("layout-change", () => this.updateActivePaneHighlight()));
    this.registerEvent(this.app.workspace.on("editor-change", () => this.scheduleCharacterCountUpdate()));
    await this.refreshDisplays();
  }

  onunload(): void {
    this.floatingToc?.destroy();
    document.body.style.removeProperty("--jnt-ruby-size");
    document.body.style.removeProperty("--jnt-pane-accent");
    document.body.style.removeProperty("--jnt-pane-outline-width");
    document.body.style.removeProperty("--jnt-pane-bar-width");
    if (this.characterCountTimer !== null) {
      window.clearTimeout(this.characterCountTimer);
      this.characterCountTimer = null;
    }
    this.clearReadingViewCounts();
    this.clearActivePaneHighlight();
  }

  async loadSettings(): Promise<void> {
    const data = await this.loadData() as Partial<JapaneseNovelToolSettings> | null;
    this.settings = Object.assign({}, DEFAULT_SETTINGS, data ?? {});
  }

  async saveSettingsAndRefresh(): Promise<void> {
    await this.saveData(this.settings);
    this.applyStyleSettings();
    this.floatingToc?.reset();
    await this.refreshDisplays();
  }

  /** 選んだ形式を次回の先頭に出す。表示には影響しないため、保存だけ行う。 */
  async rememberTimestampFormat(kind: TimestampKind, formatId: string): Promise<void> {
    const recent = this.settings.recentTimestampFormats;
    if (recent[kind]?.[0] === formatId) return;
    this.settings.recentTimestampFormats = {
      ...recent,
      [kind]: [formatId, ...(recent[kind] ?? []).filter((id) => id !== formatId)]
    };
    await this.saveData(this.settings);
  }

  private registerFloatingToc(): void {
    const toc = new FloatingToc(this);
    this.floatingToc = toc;
    const observed = new WeakSet<Document>();
    const observe = (doc: Document) => {
      if (observed.has(doc)) return;
      observed.add(doc);
      const options = { capture: true, passive: true };
      this.registerDomEvent(doc, "scroll", toc.handleScroll, options);
      this.registerDomEvent(doc, "pointermove", toc.handlePointer, options);
      this.registerDomEvent(doc, "pointerdown", toc.handlePointer, options);
      // ウィンドウの外へ出たとき
      this.registerDomEvent(doc.documentElement, "pointerleave", toc.handlePointerLeave);
    };
    observe(document);
    this.app.workspace.onLayoutReady(() =>
      this.app.workspace.iterateAllLeaves((leaf) => observe(leaf.view.containerEl.ownerDocument)));
    this.registerEvent(this.app.workspace.on("window-open", (_win, win) => observe(win.document)));
    this.registerEvent(this.app.workspace.on("editor-change", (_editor, info) =>
      toc.suppress(info instanceof MarkdownView ? info : undefined)));
    this.registerEvent(this.app.workspace.on("file-open", () => toc.suppress()));
    // 編集・閲覧モードの切り替え
    this.registerEvent(this.app.workspace.on("layout-change", () => toc.suppress()));
  }

  private applyStyleSettings(): void {
    const ratio = Number.isFinite(this.settings.rubySizeRatio)
      ? Math.min(1, Math.max(0.1, this.settings.rubySizeRatio))
      : 0.5;
    document.body.style.setProperty("--jnt-ruby-size", `${ratio}em`);
    const accent = PANE_ACCENT_COLORS[this.settings.activePaneAccentColor] ?? PANE_ACCENT_COLORS.accent;
    document.body.style.setProperty("--jnt-pane-accent", `var(${accent.variable})`);
    document.body.style.setProperty(
      "--jnt-pane-outline-width",
      `${clampWidth(this.settings.activePaneOutlineWidth, 1, 8, 2)}px`);
    document.body.style.setProperty(
      "--jnt-pane-bar-width",
      `${clampWidth(this.settings.activePaneBarWidth, 1, 16, 4)}px`);
  }

  private async refreshDisplays(): Promise<void> {
    this.headingSectionCache.clear();
    this.updateCharacterCount();
    this.updateActivePaneHighlight();
    this.app.workspace.updateOptions();
    this.app.workspace.trigger("css-change");
  }

  /** 選択範囲の変更は editor-change では通知されないため、エディタの更新から検知する。 */
  private createSelectionCountExtension() {
    return EditorView.updateListener.of((update) => {
      if (!update.selectionSet || update.docChanged) return;
      // カーソル移動だけなら文字数は変わらないので、全文を数え直さない
      if (update.startState.selection.main.empty && update.state.selection.main.empty) return;
      this.scheduleCharacterCount(100);
    });
  }

  private scheduleCharacterCountUpdate(): void {
    this.headingSectionCache.clear();
    this.scheduleCharacterCount(1000);
  }

  private scheduleCharacterCount(delay: number): void {
    if (this.characterCountTimer !== null) {
      window.clearTimeout(this.characterCountTimer);
    }
    this.characterCountTimer = window.setTimeout(() => {
      this.characterCountTimer = null;
      this.updateCharacterCount();
    }, delay);
  }

  /** 分割時にどのペインを編集しているかを示すため、アクティブなリーフにクラスを付ける。 */
  private updateActivePaneHighlight(): void {
    const workspace = this.app.workspace;
    const leaves = workspace.getLeavesOfType("markdown");
    const visibleCount = leaves.filter((leaf) =>
      leaf.getRoot() === workspace.rootSplit && leaf.view.containerEl.isShown()).length;
    const enabled = !this.settings.highlightOnlyWhenSplit || visibleCount >= 2;
    const activeView = enabled ? this.getActivePaneView() : null;

    document.body.toggleClass(
      "jnt-highlight-active-pane",
      enabled && this.settings.highlightActivePane);
    document.body.toggleClass(
      "jnt-highlight-pane-bar",
      this.settings.activePaneHighlightStyle === "bar");
    document.body.toggleClass(
      "jnt-highlight-active-line",
      enabled && this.settings.highlightActiveLine);

    for (const leaf of leaves) {
      const isActive = leaf.getRoot() === workspace.rootSplit && leaf.view === activeView;
      leaf.view.containerEl.toggleClass(ACTIVE_PANE_CLASS, isActive);
    }
  }

  /**
   * 強調対象のビューを返す。サイドバーや検索欄にフォーカスが移っても、
   * 最後に編集していたペインを強調したままにする。
   */
  private getActivePaneView(): MarkdownView | null {
    const workspace = this.app.workspace;
    const active = workspace.getActiveViewOfType(MarkdownView);
    if (active && active.leaf.getRoot() === workspace.rootSplit) return active;
    const lastEditor = workspace.activeEditor;
    if (lastEditor instanceof MarkdownView && lastEditor.leaf.getRoot() === workspace.rootSplit) {
      return lastEditor;
    }
    return null;
  }

  private clearActivePaneHighlight(): void {
    document.body.removeClasses([
      "jnt-highlight-active-pane",
      "jnt-highlight-pane-bar",
      "jnt-highlight-active-line"
    ]);
    this.app.workspace.iterateAllLeaves((leaf) => leaf.view.containerEl.removeClass(ACTIVE_PANE_CLASS));
  }

  private updateCharacterCount(): void {
    if (!this.statusBarItem) return;
    if (!this.settings.enableCharacterCount) {
      this.statusBarItem.hide();
      return;
    }

    const view = this.app.workspace.getActiveViewOfType(MarkdownView);
    if (!view) {
      this.statusBarItem.hide();
      return;
    }

    const selectedText = view.editor.getSelection();
    const hasSelection = selectedText.length > 0;
    const source = view.editor.getValue();
    const target = hasSelection ? selectedText : source;
    // 全選択でも、選択していないときと同じ文字数にする
    const startsAtTop = !hasSelection || (
      view.editor.posToOffset(view.editor.getCursor("from")) === 0
      && selectionCoversFrontmatter(source, selectedText.length)
    );
    const count = countNovelCharacters(target, this.getCountOptions(), startsAtTop);
    this.statusBarItem.setText(`${this.settings.countPrefix}${formatCount(count)}${this.settings.countSuffix}`);
    this.statusBarItem.show();
  }

  private createHeadingCountExtension() {
    const plugin = this;
    return ViewPlugin.fromClass(class {
      decorations: DecorationSet;
      private countsByLine = new Map<number, number>();
      private sections: HeadingSection[] = [];
      private commentRange: { from: number; to: number } | null = null;
      private view: EditorView;
      private pendingFullRebuild = false;
      private pendingDeltas = new Map<number, number>();
      private timer: number | null = null;

      constructor(view: EditorView) {
        this.view = view;
        this.rebuildAll(plugin, view);
      }

      update(update: ViewUpdate): void {
        this.view = update.view;
        if (update.docChanged) {
          this.decorations = this.decorations.map(update.changes);
          if (plugin.shouldRebuildAllHeadingDecorations(update)) {
            this.pendingFullRebuild = true;
          } else {
            update.changes.iterChanges((fromA, toA, fromB, _toB, inserted) => {
              const oldText = update.startState.doc.sliceString(fromA, toA);
              const newText = inserted.toString();
              if (!plugin.canUseDeltaHeadingCountUpdate(oldText, newText)) {
                this.pendingFullRebuild = true;
                return;
              }

              // デルタ更新パスでは行の増減も見出しの変化もないため、
              // 前回フル構築時のセクション一覧とコメントの範囲をそのまま使える
              const newLine = update.view.state.doc.lineAt(fromB);
              const targetLine = newLine.number - 1;
              const delta = this.needsContext(targetLine)
                ? null
                : countLineDelta(update.startState.doc.lineAt(fromA).text, newLine.text, plugin.getCountOptions());
              if (delta === null) {
                this.pendingFullRebuild = true;
                return;
              }
              if (delta === 0) {
                return;
              }

              const headings = getHeadingAncestorsFromHeadings(this.sections, targetLine);
              for (const heading of headings) {
                this.pendingDeltas.set(heading.line, (this.pendingDeltas.get(heading.line) ?? 0) + delta);
              }
            });
          }
          this.scheduleFlush();
        }
      }

      destroy(): void {
        this.clearPending();
      }

      /** 見出しの行（下線形式を含む）と、複数行コメントの中かもしれない行 */
      private needsContext(line: number): boolean {
        return this.sections.some((section) => section.line === line)
          || (this.commentRange !== null && line >= this.commentRange.from && line <= this.commentRange.to);
      }

      private scheduleFlush(): void {
        if (this.timer !== null) {
          window.clearTimeout(this.timer);
        }
        this.timer = window.setTimeout(() => {
          this.timer = null;
          if (this.pendingFullRebuild) {
            this.rebuildAll(plugin, this.view);
          } else {
            for (const [lineNumber, delta] of this.pendingDeltas) {
              const current = this.countsByLine.get(lineNumber);
              if (current === undefined) {
                this.pendingFullRebuild = true;
                break;
              }

              const next = Math.max(0, current + delta);
              this.countsByLine.set(lineNumber, next);
              this.decorations = plugin.replaceEditorHeadingDecoration(
                this.view,
                this.decorations,
                { line: lineNumber, count: next }
              );
            }

            if (this.pendingFullRebuild) {
              this.rebuildAll(plugin, this.view);
            }
          }

          this.pendingFullRebuild = false;
          this.pendingDeltas.clear();
          this.view.dispatch({});
        }, 700);
      }

      private rebuildAll(plugin: JapaneseNovelToolPlugin, view: EditorView): void {
        const result = plugin.buildEditorDecorationsWithCounts(view);
        this.decorations = result.decorations;
        this.countsByLine = result.countsByLine;
        this.sections = result.sections;
        this.commentRange = result.commentRange;
      }

      private clearPending(): void {
        if (this.timer !== null) {
          window.clearTimeout(this.timer);
          this.timer = null;
        }
        this.pendingFullRebuild = false;
        this.pendingDeltas.clear();
      }
    }, {
      decorations: (value) => value.decorations
    });
  }

  private createRubyExtension() {
    const plugin = this;
    return ViewPlugin.fromClass(class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = plugin.buildRubyDecorations(view);
      }

      update(update: ViewUpdate): void {
        if (update.docChanged || update.viewportChanged || update.selectionSet || update.focusChanged) {
          this.decorations = plugin.buildRubyDecorations(update.view);
        }
      }
    }, {
      decorations: (value) => value.decorations
    });
  }

  private buildRubyDecorations(view: EditorView): DecorationSet {
    if (!this.settings.enableRubyRendering) {
      return Decoration.none;
    }

    const builder = new RangeSetBuilder<Decoration>();
    const selections = view.state.selection.ranges;
    let lastLine = -1;

    for (const visibleRange of view.visibleRanges) {
      for (let pos = visibleRange.from; pos <= visibleRange.to;) {
        const line = view.state.doc.lineAt(pos);
        if (line.number === lastLine) {
          pos = line.to + 1;
          continue;
        }
        lastLine = line.number;

        if (selections.some((range) => range.to >= line.from && range.from <= line.to)) {
          pos = line.to + 1;
          continue;
        }

        for (const match of scanNovelMarkup(line.text, this.settings.enableKakuyomuEmphasis)) {
          const from = line.from + match.from;
          const to = line.from + match.to;
          if (this.isExcludedSyntax(view, from + 1)) continue;

          if (match.type === "emphasis") {
            if (!match.text) {
              builder.add(from, to, Decoration.replace({}));
              continue;
            }
            const bodyStart = from + "《《".length;
            const bodyEnd = bodyStart + match.text.length;
            builder.add(from, bodyStart, Decoration.replace({}));
            builder.add(bodyStart, bodyEnd, Decoration.mark({ class: "jnt-emphasis" }));
            builder.add(bodyEnd, to, Decoration.replace({}));
            continue;
          }

          const { base, prefixLength, ruby } = match;
          const isTablePipe = line.text[match.from] === "|" && base.startsWith(" ");
          let baseStart = from + prefixLength;
          const baseEnd = baseStart + base.length;
          if (isTablePipe) {
            const kanji = base.match(/[一-龠々仝〆〇ヶ]+$/);
            baseStart = kanji ? baseEnd - kanji[0].length : baseStart + 1;
            if (baseStart >= baseEnd) continue;
          } else if (prefixLength > 0) {
            builder.add(from, baseStart, Decoration.replace({}));
          }

          const rubyStart = baseEnd + "《".length;
          const rubyEnd = rubyStart + ruby.length;
          builder.add(baseStart, to, Decoration.mark({ tagName: "ruby", class: "jnt-ruby" }));
          builder.add(baseEnd, rubyStart, Decoration.replace({}));
          builder.add(rubyStart, rubyEnd, Decoration.mark({ tagName: "rt" }));
          builder.add(rubyEnd, to, Decoration.replace({}));
        }

        pos = line.to + 1;
      }
    }

    return builder.finish();
  }

  private createInvisiblesExtension() {
    const plugin = this;
    return ViewPlugin.fromClass(class {
      decorations: DecorationSet;
      private builtWithWhitespace: boolean;
      private builtWithLineBreaks: boolean;

      constructor(view: EditorView) {
        this.decorations = plugin.buildInvisibleDecorations(view);
        this.builtWithWhitespace = plugin.settings.showWhitespaceMarks;
        this.builtWithLineBreaks = plugin.settings.showLineBreakMarks;
      }

      update(update: ViewUpdate): void {
        // 設定トグルは docChanged を伴わないため、前回構築時の設定と
        // 比較して変化を検知する(update はあらゆるトランザクションで呼ばれる)
        const settingsChanged = this.builtWithWhitespace !== plugin.settings.showWhitespaceMarks
          || this.builtWithLineBreaks !== plugin.settings.showLineBreakMarks;
        if (update.docChanged || update.viewportChanged || settingsChanged) {
          this.decorations = plugin.buildInvisibleDecorations(update.view);
          this.builtWithWhitespace = plugin.settings.showWhitespaceMarks;
          this.builtWithLineBreaks = plugin.settings.showLineBreakMarks;
        }
      }
    }, {
      decorations: (value) => value.decorations
    });
  }

  private buildInvisibleDecorations(view: EditorView): DecorationSet {
    const showWhitespace = this.settings.showWhitespaceMarks;
    const showLineBreaks = this.settings.showLineBreakMarks;
    if (!showWhitespace && !showLineBreaks) {
      return Decoration.none;
    }

    const builder = new RangeSetBuilder<Decoration>();
    const lastLineNumber = view.state.doc.lines;
    let lastLine = -1;

    for (const visibleRange of view.visibleRanges) {
      for (let pos = visibleRange.from; pos <= visibleRange.to;) {
        const line = view.state.doc.lineAt(pos);
        if (line.number === lastLine) {
          pos = line.to + 1;
          continue;
        }
        lastLine = line.number;

        if (showWhitespace) {
          // ルビ表示の <ruby> マークと空白マークが重なると要素が分割され、
          // ルビが本文の一部にしか掛からなくなるため、ルビ記法の範囲内は除外する
          let excludedRanges: Array<{ from: number; to: number }> | null = null;
          if (this.settings.enableRubyRendering && line.text.includes("《")) {
            excludedRanges = [];
            for (const match of scanNovelMarkup(line.text, this.settings.enableKakuyomuEmphasis)) {
              if (match.type === "ruby") excludedRanges.push({ from: match.from, to: match.to });
            }
          }

          WHITESPACE_MARK_REGEXP.lastIndex = 0;
          let match: RegExpExecArray | null;
          while ((match = WHITESPACE_MARK_REGEXP.exec(line.text)) !== null) {
            const indexInLine = match.index;
            if (excludedRanges?.some((range) => indexInLine >= range.from && indexInLine < range.to)) {
              continue;
            }
            const from = line.from + indexInLine;
            const className = match[0] === "　" ? "jnt-ws-full" : "jnt-ws-tab";
            builder.add(from, from + 1, Decoration.mark({ class: className }));
          }
        }

        if (showLineBreaks && line.number < lastLineNumber) {
          // side: 2 で見出しカウントバッジ(side: 1)より後ろに表示する
          builder.add(line.to, line.to, Decoration.widget({ widget: LINE_BREAK_WIDGET, side: 2 }));
        }

        pos = line.to + 1;
      }
    }

    return builder.finish();
  }

  private isExcludedSyntax(view: EditorView, pos: number): boolean {
    const node = syntaxTree(view.state).resolve(pos);
    const nodeName = node.name;
    const parentName = node.parent?.name ?? "";
    return /code|image/i.test(nodeName) || /code|image/i.test(parentName);
  }

  private buildEditorDecorationsWithCounts(view: EditorView): {
    decorations: DecorationSet;
    countsByLine: Map<number, number>;
    sections: HeadingSection[];
    commentRange: { from: number; to: number } | null;
  } {
    if (!this.settings.showHeadingCounts) {
      return { decorations: Decoration.none, countsByLine: new Map(), sections: [], commentRange: null };
    }

    const source = view.state.doc.toString();
    const sections = getHeadingSections(source, this.getCountOptions());
    const countsByLine = new Map<number, number>();
    const decorations = sections.map((section) => {
      countsByLine.set(section.line, section.count);
      const line = view.state.doc.line(section.line + 1);
      return Decoration.widget({
        widget: new HeadingCountWidget(section.count),
        side: 1
      }).range(line.to);
    });
    const commentRange = this.settings.excludeCommentsFromCount ? findMultilineCommentRange(source) : null;
    return { decorations: Decoration.set(decorations, true), countsByLine, sections, commentRange };
  }

  private replaceEditorHeadingDecoration(
    view: EditorView,
    decorations: DecorationSet,
    section: Pick<HeadingSection, "line" | "count">
  ): DecorationSet {
    const line = view.state.doc.line(section.line + 1);
    return decorations.update({
      filter: (from) => from !== line.to,
      add: [Decoration.widget({
        widget: new HeadingCountWidget(section.count),
        side: 1
      }).range(line.to)],
      sort: true
    });
  }

  private canUseDeltaHeadingCountUpdate(oldText: string, newText: string): boolean {
    const changedText = oldText + newText;
    if (/[\r\n]/.test(changedText)) {
      return false;
    }

    if (/[#*_~=`>[\]()!|｜《》﹅﹆・%]/.test(changedText)) {
      return false;
    }

    return true;
  }

  private shouldRebuildAllHeadingDecorations(update: ViewUpdate): boolean {
    let shouldRebuild = false;
    let changeCount = 0;
    update.changes.iterChangedRanges((fromA, _toA, fromB, toB) => {
      changeCount += 1;
      if (changeCount > 1) {
        shouldRebuild = true;
        return;
      }

      if (shouldRebuild) {
        return;
      }

      const changedText = update.view.state.doc.sliceString(fromB, toB);
      const line = update.view.state.doc.lineAt(fromB);
      const oldLine = update.startState.doc.lineAt(fromA);
      // 変更文字列だけでは、その行が Callout 内かどうかを判定できない。
      // 引用行の編集はブロック全体の文脈を使って再集計する。
      shouldRebuild = (this.settings.excludeCalloutsFromCount
          && (/^[ \t]*>/.test(oldLine.text) || /^[ \t]*>/.test(line.text)))
        || /^\s{0,3}#{1,6}\s/.test(oldLine.text)
        || /^#{1,6}\s/.test(line.text)
        || /\n\s{0,3}#{1,6}\s/.test(changedText)
        || /^[=-]+$/.test(oldLine.text.trim())
        || /^[=-]+$/.test(line.text.trim());
    });
    return shouldRebuild;
  }

  private async decorateReadingView(element: HTMLElement, context: MarkdownPostProcessorContext): Promise<void> {
    if (!this.settings.showHeadingCounts) {
      return;
    }

    const headings = Array.from(element.querySelectorAll("h1, h2, h3, h4, h5, h6"));
    if (headings.length === 0) {
      return;
    }

    const file = this.app.vault.getAbstractFileByPath(context.sourcePath);
    if (!(file instanceof TFile) || file.extension !== "md") {
      return;
    }

    const sections = await this.getCachedHeadingSections(file);
    const sectionInfo = context.getSectionInfo(element);
    for (const heading of headings) {
      if (heading.querySelector(".jnt-heading-count-reading")) {
        continue;
      }

      const level = Number.parseInt(heading.tagName.slice(1), 10);
      const section = this.findReadingSection(sections, level, heading.textContent ?? "", sectionInfo?.lineStart);
      if (!section) {
        continue;
      }

      const countElement = createSpan({
        cls: "jnt-heading-count jnt-heading-count-reading",
        text: formatCount(section.count)
      });
      heading.appendChild(countElement);
    }
  }

  private async getCachedHeadingSections(file: TFile): Promise<HeadingSection[]> {
    const cached = this.headingSectionCache.get(file.path);
    if (cached && cached.mtime === file.stat.mtime) {
      return cached.sections;
    }

    const source = await this.app.vault.cachedRead(file);
    const sections = getHeadingSections(source, this.getCountOptions());
    this.headingSectionCache.set(file.path, { mtime: file.stat.mtime, sections });
    return sections;
  }

  private findReadingSection(sections: HeadingSection[], level: number, text: string, lineStart?: number): HeadingSection | undefined {
    const normalizedText = text.replace(/\d[\d,]*$/, "").trim();
    const exactLine = lineStart === undefined
      ? undefined
      : sections.find((section) => section.line === lineStart && section.level === level);
    return exactLine ?? sections.find((section) => section.level === level && section.text === normalizedText);
  }

  private clearReadingViewCounts(): void {
    document.querySelectorAll(".jnt-heading-count-reading").forEach((element) => element.remove());
  }

  private getCountOptions(): CountOptions {
    return {
      excludeWhitespace: this.settings.excludeWhitespaceFromCount,
      excludeNewlines: this.settings.excludeNewlinesFromCount,
      excludeRuby: this.settings.excludeRubyFromCount,
      excludeCallouts: this.settings.excludeCalloutsFromCount,
      excludeComments: this.settings.excludeCommentsFromCount,
      excludeFrontmatter: this.settings.excludeFrontmatterFromCount,
      excludeHeadings: this.settings.excludeHeadingsFromCount,
      excludeMarkdownControls: this.settings.excludeMarkdownControlsFromCount,
      enableKakuyomuEmphasis: this.settings.enableKakuyomuEmphasis
    };
  }
}

const WHITESPACE_MARK_REGEXP = /[\t\u3000]/g;

class LineBreakWidget extends WidgetType {
  toDOM(): HTMLElement {
    const element = createSpan({ cls: "jnt-line-break-mark", text: "↵" });
    return element;
  }

  eq(): boolean {
    return true;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const LINE_BREAK_WIDGET = new LineBreakWidget();

class HeadingCountWidget extends WidgetType {
  constructor(private readonly count: number) {
    super();
  }

  toDOM(): HTMLElement {
    const element = createSpan({
      cls: "jnt-heading-count jnt-heading-count-editor-widget",
      text: formatCount(this.count)
    });
    return element;
  }

  eq(other: HeadingCountWidget): boolean {
    return other.count === this.count;
  }
}

function renderNovelMarkup(root: HTMLElement, enableKakuyomuEmphasis: boolean): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest("code, pre, script, style, ruby")) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || !/[｜《》]/.test(node.nodeValue)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const nodes: Text[] = [];
  while (walker.nextNode()) {
    nodes.push(walker.currentNode as Text);
  }

  for (const node of nodes) {
    const fragment = createFragment();
    const tokens = parseNovelMarkup(node.nodeValue ?? "", enableKakuyomuEmphasis);
    let changed = false;

    for (const token of tokens) {
      if (token.type === "text") {
        fragment.appendText(token.text);
        continue;
      }

      changed = true;
      if (token.type === "ruby") {
        const ruby = createEl("ruby");
        ruby.addClass("jnt-ruby");
        ruby.appendText(token.base);
        const rt = createEl("rt");
        rt.appendText(token.ruby);
        ruby.appendChild(rt);
        fragment.appendChild(ruby);
        continue;
      }

      if (!token.text) continue;
      const span = createSpan();
      span.addClass("jnt-emphasis");
      span.appendText(token.text);
      fragment.appendChild(span);
    }

    if (changed) {
      node.parentNode?.replaceChild(fragment, node);
    }
  }
}

function renderJapaneseIndentation(root: HTMLElement, context: MarkdownPostProcessorContext, editor?: Editor): void {
  const paragraph = root.querySelector("p");
  if (!paragraph || !editor) {
    return;
  }

  const sectionInfo = context.getSectionInfo(root);
  if (!sectionInfo) {
    return;
  }

  const editorLines = getEditorLines(editor, sectionInfo.lineStart, sectionInfo.lineEnd);
  const childNodes = formattedIndentChildNodes(paragraph, editorLines);
  paragraph.replaceChildren(...childNodes);
}

function formattedIndentChildNodes(paragraph: HTMLParagraphElement, editorLines: readonly string[]): ChildNode[] {
  const lines = editorLines.slice(1);

  return Array.from(paragraph.childNodes).map((childNode) => {
    const text = childNode.textContent;
    if (text == null) {
      return childNode;
    }

    if (childNode.nodeName === "#text" && text.startsWith("\n")) {
      const line = lines.shift();
      if (line == null) {
        return childNode;
      }

      const space = line.match(/^\s+/)?.[0];
      if (space == null) {
        return childNode;
      }

      const chars = Array.from(text);
      chars.splice(1, 0, space);
      const clone = childNode.cloneNode() as ChildNode;
      clone.textContent = chars.join("");
      return clone;
    }

    return childNode;
  });
}

function getEditorLines(editor: Editor, lineStart: number, lineEnd: number): string[] {
  const editorLines: string[] = [];
  for (let lineNumber = lineStart; lineNumber <= lineEnd; lineNumber += 1) {
    const line = editor.getLine(lineNumber);
    if (line == null) {
      continue;
    }

    if (/^ *> ?\[!.+?\]/.test(line)) {
      continue;
    }

    const quoteSymbol = line.match(/^((>| )*)?>/)?.[0];
    if (quoteSymbol != null) {
      const chars = Array.from(line);
      chars.splice(0, quoteSymbol.length);
      editorLines.push(chars.join(""));
      continue;
    }

    editorLines.push(line);
  }
  return editorLines;
}

function insertRuby(editor: Editor): void {
  const selection = editor.getSelection();
  const text = selection.length > 0 ? `｜${selection}《》` : "｜《》";
  editor.replaceSelection(text);
  const cursor = editor.getCursor();
  editor.setCursor({ line: cursor.line, ch: Math.max(0, cursor.ch - 1) });
}

function insertEmphasis(editor: Editor, format: "kakuyomu" | "aozora", emphasisMark: string): void {
  const selection = editor.getSelection();
  if (format === "aozora") {
    const mark = Array.from(emphasisMark.trim())[0] ?? "﹅";
    const markCount = Math.max(1, Array.from(selection.replace(/\r?\n/g, "")).length);
    editor.replaceSelection(selection.length > 0 ? `｜${selection}《${mark.repeat(markCount)}》` : `｜《${mark}》`);
    return;
  }
  const marked = selection.replace(/[^\r\n\u2028\u2029]+/g, "《《$&》》");
  editor.replaceSelection(selection.length > 0 ? marked : "《《》》");
  if (selection.length === 0) {
    const cursor = editor.getCursor();
    editor.setCursor({ line: cursor.line, ch: Math.max(0, cursor.ch - 2) });
  }
}

function removeMarkupFromSelection(editor: Editor, enableKakuyomuEmphasis: boolean): void {
  const selection = editor.getSelection();
  if (selection.length === 0) return;
  editor.replaceSelection(removeNovelMarkup(selection, enableKakuyomuEmphasis));
}

function copyHeadingSection(editor: Editor, includeHeading: boolean): void {
  const source = editor.getValue();
  const offset = editor.posToOffset(editor.getCursor());
  const range = getHeadingSectionRangeAtOffset(source, offset);

  const lines = source.split(/\r\n|\r|\n/);
  // セクション以外(前文・全文)は見出しがないため常に先頭から
  const startLine = range.kind === "section" && !includeHeading ? range.bodyStartLine : range.headingLine;
  const text = lines.slice(startLine, range.endLine).join("\n").replace(/\n+$/, "");
  if (text.length === 0) {
    new Notice("コピーする本文がありません");
    return;
  }

  const successMessage = range.kind === "document"
    ? "全文をコピーしました(見出しなし)"
    : range.kind === "preamble"
      ? "前文をコピーしました"
      : includeHeading
        ? "セクションをコピーしました(見出しを含む)"
        : "セクションをコピーしました(見出しを除く)";
  void navigator.clipboard.writeText(text).then(
    () => new Notice(successMessage),
    () => new Notice("クリップボードへのコピーに失敗しました")
  );
}
