import { Editor, EditorPosition, EditorSuggest, EditorSuggestContext, EditorSuggestTriggerInfo } from "obsidian";
import type JapaneseNovelToolPlugin from "./main";
import { findTimestampTrigger, orderTimestampFormats, TimestampKind } from "./timestamp";

interface TimestampSuggestion {
  kind: TimestampKind;
  formatId: string;
  /** 候補に表示した文字列。選択時に再計算せず、見えていたとおりに挿入する。 */
  text: string;
}

export class TimestampSuggest extends EditorSuggest<TimestampSuggestion> {
  constructor(private readonly plugin: JapaneseNovelToolPlugin) {
    super(plugin.app);
    this.setInstructions([
      { command: "↑↓", purpose: "形式を選択" },
      { command: "↵", purpose: "挿入" },
      { command: "esc", purpose: "閉じる" }
    ]);
  }

  onTrigger(cursor: EditorPosition, editor: Editor): EditorSuggestTriggerInfo | null {
    if (!this.plugin.settings.enableTimestamp) return null;
    const line = editor.getLine(cursor.line);
    const trigger = findTimestampTrigger(line.slice(0, cursor.ch), line.slice(cursor.ch));
    if (!trigger) return null;
    return { start: { line: cursor.line, ch: trigger.from }, end: cursor, query: trigger.kind };
  }

  getSuggestions(context: EditorSuggestContext): TimestampSuggestion[] {
    const kind = context.query as TimestampKind;
    const now = new Date();
    return orderTimestampFormats(kind, this.plugin.settings.recentTimestampFormats[kind] ?? [])
      .map(({ id, format }) => ({ kind, formatId: id, text: format(now) }));
  }

  renderSuggestion(suggestion: TimestampSuggestion, el: HTMLElement): void {
    el.setText(suggestion.text);
  }

  selectSuggestion(suggestion: TimestampSuggestion): void {
    if (!this.context) return;
    const { editor, start, end } = this.context;
    editor.replaceRange(suggestion.text, start, end);
    editor.setCursor({ line: start.line, ch: start.ch + suggestion.text.length });
    this.close();
    void this.plugin.rememberTimestampFormat(suggestion.kind, suggestion.formatId);
  }
}
