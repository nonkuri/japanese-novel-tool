import assert from "node:assert/strict";
import { test } from "node:test";
import { EditorState } from "@codemirror/state";
import { Plugin, timers } from "./plugin.mjs";

const SETTINGS = {
  showHeadingCounts: true,
  enableKakuyomuEmphasis: true,
  excludeWhitespaceFromCount: true,
  excludeNewlinesFromCount: true,
  excludeRubyFromCount: true,
  excludeCalloutsFromCount: true,
  excludeCommentsFromCount: true
};

/** source の ¦ の位置に text を入力（text が負数ならその文字数を削除）し、見出し横の文字数を全文の再計算と比べる。 */
function type(source, text, overrides = {}) {
  const from = source.indexOf("¦");
  const plugin = new Plugin();
  plugin.settings = { ...SETTINGS, ...overrides };
  const view = { state: EditorState.create({ doc: source.replace("¦", "") }), dispatch() {} };
  const create = () => plugin.createHeadingCountExtension().create(view);
  const counter = create();
  const changes = typeof text === "number" ? { from, to: from - text } : { from, insert: text };
  const transaction = view.state.update({ changes });
  view.state = transaction.state;
  counter.update({ view, docChanged: true, changes: transaction.changes, startState: transaction.startState });
  const rebuilt = counter.pendingFullRebuild;
  for (const [id, callback] of timers) {
    timers.delete(id);
    callback();
  }
  const entries = ({ countsByLine }) => Array.from(countsByLine, ([line, count]) => `${line}:${count}`).sort();
  assert.deepEqual(entries(counter), entries(create()), source);
  return { count: counter.countsByLine.get(0), rebuilt };
}

test("ふつうの本文とルビの編集は、全体を数え直さずに正しく反映する", () => {
  assert.deepEqual(type("# 章\n本¦文", "あ"), { count: 3, rebuilt: false });
  assert.deepEqual(type("# 章\n月《つ¦き》", "う"), { count: 1, rebuilt: false });
  assert.deepEqual(type("# 章\n｜はな子《はな¦こ》", -1), { count: 3, rebuilt: false });
  assert.deepEqual(type("# 章\n《《傍¦点》》の語", "あ"), { count: 5, rebuilt: false });
});

test("前後の行で結果が変わりうる編集は、全体を数え直す", () => {
  const controls = { excludeMarkdownControlsFromCount: true };
  for (const [source, text, overrides] of [
    ["# 章\n%%\nメ¦モ\n%%\n本文", "あ"],
    ["# 章\n%¦%メモ\n本文%%", "あ"],
    ["# 章\n¦\n---\n本文", "あ"],
    ["# 章\n見出¦し\n---\n本文", "あ"],
    ["# 章\n¦> 引用\n---\n本文", "あ", { excludeCalloutsFromCount: false }],
    ["# 章\n¦```\n## 節\n```", "あ"],
    ["# 章\n本文%%メ¦モ%%", "あ"],
    ["# 章\n[[人物¦/花子|花子]]と", "あ", controls],
    ["# 章\n本文\n#¦", "日記", { ...controls, excludeNewlinesFromCount: false }],
    ["# 章\n> [!note]\n%%注%%> [¦!note]\n本文", " "],
    ["# 章\n[参照](\nhttps://example.com/¦)", "a", controls],
    ["# 章\n[参照](\nhttps:¦//example.com/\n)", "a", controls],
    ["# 章\n> [!note]\n%%注%%¦\n> 本文\n末尾", "あ"],
    ["# 章\n¦｜複数\n行《よみ》", -1],
    ["# 章\n｜複数\n¦｜はな子《はなこ》", -1],
    // ルビでなくなる編集と、前の行の ｜ から続くルビ
    ["# 章\n月¦《つき》", "ひ"],
    ["# 章\n｜複数\nい《よ¦み》", "あ"]
  ]) {
    assert.equal(type(source, text, overrides).rebuilt, true, source);
  }
});

test("ルビ・傍点の除去後に番号付きリストや字下げになる行は前後の行も含めて数える", () => {
  const controls = { excludeMarkdownControlsFromCount: true };
  for (const prefix of ["《《1.》》", "《《1》》.", "｜1《いち》."]) {
    assert.deepEqual(type("# 章\n" + prefix + "¦\n本文", " ", controls), { count: 2, rebuilt: true });
    assert.deepEqual(type("# 章\n" + prefix + "¦\n本文", "次", controls), { count: 5, rebuilt: true });
  }
  assert.equal(type("# 章\n-\n《《¦本文》》", "　", { ...controls, excludeWhitespaceFromCount: false }).count, 2);
  assert.equal(type("# 章\n-\n《《¦》》\n本文", "あ", { ...controls, excludeNewlinesFromCount: false }).count, 4);
});

test("括弧の数が一致しても、行内で閉じないリンクの途中は差分で数えない", () => {
  const controls = { excludeMarkdownControlsFromCount: true };
  assert.deepEqual(type("# 章\n1) [参照](\nhttps://example.com/¦\n) (注", "a", controls), { count: 6, rebuilt: true });
  assert.equal(type("# 章\n]] [[人物/\n花¦子\n|表示]] [[", "あ", controls).rebuilt, true);
  assert.equal(type("# 章\n[参照](url) と [[人物|名]]\n月《つ¦き》", "う", controls).rebuilt, false);
});
