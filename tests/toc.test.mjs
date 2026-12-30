import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/toc.ts"],
  bundle: true,
  format: "esm",
  write: false,
  // toc.ts が実行時に参照する obsidian の値は、ここで試す関数では使わない
  plugins: [{
    name: "obsidian-stub",
    setup(b) {
      b.onResolve({ filter: /^obsidian$/ }, () => ({ path: "obsidian", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: "export class MarkdownView {}" }));
    }
  }]
});
const { findCurrentHeadingIndex, formatHeadingLabel, placeNearPointer } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

test("表示の先頭行が属する見出しを返す", () => {
  const lines = [2, 10, 20];
  assert.equal(findCurrentHeadingIndex(lines, 0), -1);
  assert.equal(findCurrentHeadingIndex(lines, 2), 0);
  assert.equal(findCurrentHeadingIndex(lines, 19.4), 1);
  // 見出しへ移動した直後の端数
  assert.equal(findCurrentHeadingIndex(lines, 19.9), 2);
  assert.equal(findCurrentHeadingIndex(lines, 500), 2);
  assert.equal(findCurrentHeadingIndex([], 5), -1);
  // 連続する見出しで、次の見出しを選ばない
  assert.equal(findCurrentHeadingIndex([0, 1, 2], 0), 0);
  assert.equal(findCurrentHeadingIndex([0, 1, 2], 0.9), 1);
});

test("目次の見出しからルビ・傍点・リンク・強調の記法を外す", () => {
  assert.equal(formatHeadingLabel("第一章　｜邂逅《かいこう》", true), "第一章　邂逅");
  assert.equal(formatHeadingLabel("試験《《段階》》", true), "試験段階");
  assert.equal(formatHeadingLabel("[[人物/花子|花子]]と[海](https://example.com)", true), "花子と海");
  assert.equal(formatHeadingLabel("[[人物/花子|花子]]と月《つき》", true), "花子と月");
  assert.equal(formatHeadingLabel("|はな子《はなこ》の章", true), "はな子の章");
  assert.equal(formatHeadingLabel("**序章** - *始まり*", true), "序章 - 始まり");
});

test("ポインタの横に置き、ペインの端でははみ出さない", () => {
  const pane = { width: 800, height: 600 };
  const panel = { width: 200, height: 300 };
  const place = (x, y) => placeNearPointer({ x, y }, pane, panel);
  assert.deepEqual(place(300, 300), { left: 316, top: 150 });
  assert.deepEqual(place(700, 300), { left: 484, top: 150 });
  assert.deepEqual(place(300, 10), { left: 316, top: 8 });
  assert.deepEqual(place(300, 590), { left: 316, top: 292 });
  // 左右どちらにも余白付きでは入らないときは、広い側の端に寄せる
  const narrow = (x) => placeNearPointer({ x, y: 300 }, { width: 300, height: 600 }, { width: 180, height: 300 }).left;
  assert.equal(narrow(100), 112);
  assert.equal(narrow(200), 8);
  // ペインが狭く、左右どちらにも入らない場合
  assert.deepEqual(placeNearPointer({ x: 120, y: 100 }, { width: 240, height: 200 }, panel), { left: 8, top: 8 });
});
