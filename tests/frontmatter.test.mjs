import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { EditorState } from "@codemirror/state";
import { Plugin, timers } from "./plugin.mjs";

const { outputFiles } = await build({
  entryPoints: ["src/count.ts"],
  bundle: true,
  format: "esm",
  write: false
});
const { countNovelCharacters, getHeadingSectionRangeAtOffset, getHeadingSections, selectionCoversFrontmatter } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

const OPTIONS = { excludeWhitespace: true, excludeNewlines: true };
const headings = (source) => getHeadingSections(source, OPTIONS).map(({ line, level, text }) => [line, level, text]);

test("frontmatterの最後のプロパティを見出しとして扱わない", () => {
  for (const newline of ["\n", "\r\n"]) {
    const source = ["---", "title: テスト", "# YAMLのコメント", "---", "", "# 第1章", "本文"].join(newline);
    assert.deepEqual(getHeadingSections(source, OPTIONS), [{ line: 5, level: 1, text: "第1章", count: 2 }]);
  }
  assert.deepEqual(headings("---\n---\n# 章"), [[2, 1, "章"]]);
});

test("frontmatter以外の --- は従来どおりsetext見出しになる", () => {
  assert.deepEqual(headings("---\ntitle: a\n---\n見出し\n---\n本文"), [[3, 2, "見出し"]]);
  assert.deepEqual(headings("\n---\n見出し\n---"), [[2, 2, "見出し"]]);
  assert.deepEqual(headings("--- \ntitle: a\n---"), [[1, 2, "title: a"]]);
  // 閉じていない frontmatter は本文として扱う
  assert.deepEqual(headings("---\ntitle: a\n# 章"), [[2, 1, "章"]]);
});

test("frontmatter内と前文のカーソルでは、最初の見出しの直前までをコピー範囲にする", () => {
  const source = "---\ntitle: a\n---\n前文\n# 章\n本文";
  for (const offset of [source.indexOf("title"), source.indexOf("前文")]) {
    assert.deepEqual(getHeadingSectionRangeAtOffset(source, offset),
      { headingLine: 0, bodyStartLine: 0, endLine: 4, kind: "preamble" });
  }
  assert.equal(getHeadingSectionRangeAtOffset("---\ntitle: a\n---\n本文", 6).kind, "document");
});

test("見出しを除外しても、全文のカウントからfrontmatterの行を落とさない", () => {
  const options = { ...OPTIONS, excludeHeadings: true };
  const source = "---\ntitle: a\n---\n# 章\n本文";
  assert.equal(countNovelCharacters(source, options, true), "---title:a---本文".length);
  assert.equal(countNovelCharacters("---\na: b\n---", options, true), "---a:b---".length);
  const withNewlines = { excludeHeadings: true };
  assert.equal(countNovelCharacters(source, withNewlines, true), "---\ntitle: a\n---\n本文".length);
});

test("区切り線で始まるセクション本文や、Callout除去後の本文をfrontmatterと誤認しない", () => {
  const options = { ...OPTIONS, excludeHeadings: true, excludeCallouts: true };
  const [chapter] = getHeadingSections("# 章\n---\n小見出し\n---\n本文", options);
  assert.equal(chapter.count, "---" .length + "---".length + 2);
  assert.equal(countNovelCharacters("> [!note]\n> x\n\n---\n小見出し\n---\n本文", options, true), 8);
});

test("frontmatterの区切りを編集すると見出しを再集計する", () => {
  const plugin = new Plugin();
  plugin.settings = { showHeadingCounts: true, excludeWhitespaceFromCount: true, excludeNewlinesFromCount: true };
  const view = { state: EditorState.create({ doc: "---\ntitle: a\n---\n# 章\n本文" }), dispatch() {} };
  const counter = plugin.createHeadingCountExtension().create(view);
  // vm の別 realm で作られた配列は deepEqual で一致しないため、作り直して比べる
  const counts = () => Array.from(counter.countsByLine, ([line, count]) => [line, count]);
  const edit = (from, to, insert) => {
    const transaction = view.state.update({ changes: { from, to, insert } });
    view.state = transaction.state;
    counter.update({ view, docChanged: true, changes: transaction.changes, startState: transaction.startState });
    for (const [id, callback] of timers) {
      timers.delete(id);
      callback();
    }
    return counts();
  };
  assert.deepEqual(counts(), [[3, 2]]);
  assert.deepEqual(edit(4, 4, "x"), [[3, 2]]);
  assert.deepEqual(edit(3, 3, "x").map(([line]) => line), [1, 3]);
  assert.deepEqual(edit(3, 4, ""), [[3, 2]]);
});

test("フロントマターを数えない設定では、先頭のfrontmatterだけを除外する", () => {
  const options = { ...OPTIONS, excludeFrontmatter: true };
  const source = "---\ntitle: テスト\n---\n本文";
  assert.equal(countNovelCharacters(source, options, true), 2);
  assert.equal(countNovelCharacters(source.replace(/\n/g, "\r\n"), options, true), 2);
  assert.equal(countNovelCharacters(source, OPTIONS, true), 17);
  assert.equal(countNovelCharacters("---\na: b\n---", options, true), 0);
  assert.equal(countNovelCharacters("本文\n---\n続き\n---", options, true), 10);
  // 途中からの選択範囲は、区切り線で始まっていてもすべて数える
  assert.equal(countNovelCharacters("---\n続き\n---", options), 8);
});

test("選択範囲がfrontmatter全体を含むかを、ノート全文の区切りで判定する", () => {
  const notClosed = "---\n冒頭\n----\n続き";
  for (const end of ["---\n冒頭\n--", "---\n冒頭\n---", "---\n冒頭\n----", notClosed]) {
    assert.equal(selectionCoversFrontmatter(notClosed, end.length), false, end);
  }
  const closed = "---\na: b\n---\n本文";
  assert.equal(selectionCoversFrontmatter(closed, "---\na: b\n--".length), false);
  assert.equal(selectionCoversFrontmatter(closed, "---\na: b\n---".length), true);
  assert.equal(selectionCoversFrontmatter(closed, closed.length), true);
});
