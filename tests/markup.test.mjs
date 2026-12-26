import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
  stdin: {
    contents: 'export * from "./src/parser"; export { countNovelCharacters } from "./src/count";',
    resolveDir: process.cwd()
  },
  bundle: true,
  format: "esm",
  write: false
});
const {
  KAKUYOMU_EMPHASIS_REGEXP, NOVEL_RUBY_REGEXP,
  parseNovelMarkup, removeNovelMarkup, countNovelCharacters
} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

test("漢字の直後でもカクヨム傍点の本文だけを強調する", () => {
  for (const prefix of ["試験", "テスト", "人々", "｜試験", "| 試験"]) {
    const source = prefix + "《《段階》》";
    assert.deepEqual(parseNovelMarkup(source, true), [
      { type: "text", text: prefix },
      { type: "emphasis", text: "段階" }
    ]);
    assert.equal(removeNovelMarkup(source, true), prefix + "段階");
    // ライブプレビューではルビと傍点を別々に検索する。
    assert.equal(source.match(NOVEL_RUBY_REGEXP), null);
    assert.deepEqual(source.match(KAKUYOMU_EMPHASIS_REGEXP), ["《《段階》》"]);
  }
  assert.equal(countNovelCharacters("試験《《段階》》", { excludeRuby: true, enableKakuyomuEmphasis: true }), 4);
});

test("カクヨム傍点がオフなら二重山括弧を原文のまま残す", () => {
  for (const source of ["試験《《段階》》", "｜試験《《段階》》", "試験《《》》"]) {
    assert.deepEqual(parseNovelMarkup(source, false), [{ type: "text", text: source }]);
    assert.equal(removeNovelMarkup(source, false), source);
    assert.equal(countNovelCharacters(source, { excludeRuby: true, enableKakuyomuEmphasis: false }), source.length);
  }
});

test("空の傍点に続く傍点を巻き込まない", () => {
  const source = "試験《《》》《《段階》》";
  assert.equal(source.match(NOVEL_RUBY_REGEXP), null);
  assert.deepEqual(source.match(KAKUYOMU_EMPHASIS_REGEXP), ["《《》》", "《《段階》》"]);
  assert.equal(removeNovelMarkup(source, true), "試験段階");
});

test("傍点の前後にあるルビと青空文庫形式の傍点を独立して扱う", () => {
  const source = "｜試験《しけん》《《段階》》漢字《かんじ》|かな《カナ》｜重要《﹅﹅》";
  assert.deepEqual(parseNovelMarkup(source, true), [
    { type: "ruby", base: "試験", ruby: "しけん" },
    { type: "emphasis", text: "段階" },
    { type: "ruby", base: "漢字", ruby: "かんじ" },
    { type: "ruby", base: "かな", ruby: "カナ" },
    { type: "emphasis", text: "重要" }
  ]);
  assert.deepEqual(source.match(NOVEL_RUBY_REGEXP), ["｜試験《しけん》", "漢字《かんじ》", "|かな《カナ》", "｜重要《﹅﹅》"]);
  assert.equal(removeNovelMarkup(source, false), "試験《《段階》》漢字かな重要");
});

test("パイプから傍点をまたいで次のルビまで取り込まない", () => {
  const source = "| 試験《《段階》》次《つぎ》 |";
  assert.deepEqual(source.match(NOVEL_RUBY_REGEXP), ["次《つぎ》"]);
  assert.equal(removeNovelMarkup(source, true), "| 試験段階次 |");
});

test("複数行の選択範囲に付けた青空文庫形式の傍点を除去できる", () => {
  const source = "｜あい\nうえ《﹅﹅﹅﹅》";
  assert.equal(removeNovelMarkup(source, true), "あい\nうえ");
  assert.equal(removeNovelMarkup(source, false), "あい\nうえ");
});

test("入力途中の傍点や改行をまたぐ読みをルビにしない", () => {
  for (const source of ["試験《《段階》", "試験《し\nけん》", "試験《し\r\nけん》", "試験《し\u2028けん》", "試験《し\u2029けん》"]) {
    assert.equal(source.match(NOVEL_RUBY_REGEXP), null);
    assert.equal(removeNovelMarkup(source, true), source);
  }
});
