import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { EditorState } from "@codemirror/state";
import { Plugin } from "./plugin.mjs";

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
  parseNovelMarkup, removeNovelMarkup, removeSelectedNovelMarkup, countNovelCharacters
} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

// 先頭に空行を置き、編集中の行を装飾しないエディタの挙動を再現する。
function livePreview(source, enableKakuyomuEmphasis = true) {
  const plugin = new Plugin();
  plugin.settings = { enableRubyRendering: true, enableKakuyomuEmphasis };
  const state = EditorState.create({ doc: "\n" + source });
  const view = { state, visibleRanges: [{ from: 0, to: state.doc.length }] };
  const { decorations } = plugin.createRubyExtension().create(view);
  const marks = [];
  for (const cursor = decorations.iter(); cursor.value; cursor.next()) {
    const { tagName, class: cls } = cursor.value.spec;
    marks.push([tagName ?? cls ?? "hide", state.sliceDoc(cursor.from, cursor.to)]);
  }
  return marks;
}

async function loadCommands() {
  const commands = new Map();
  const plugin = new Plugin();
  Object.assign(plugin, {
    app: { workspace: { on() {} } },
    loadData() { return {}; },
    applyStyleSettings() {},
    addStatusBarItem() {},
    addSettingTab() {},
    registerEditorExtension() {},
    registerEditorSuggest() {},
    registerFloatingToc() {},
    registerMarkdownPostProcessor() {},
    registerEvent() {},
    refreshDisplays() {},
    addCommand(command) { commands.set(command.id, command.editorCallback); }
  });
  await plugin.onload();
  return commands;
}

function emphasisMarks(text) {
  return [["hide", "《《"], ["jnt-emphasis", text], ["hide", "》》"]];
}

test("漢字の直後でもカクヨム傍点の本文だけを強調する", () => {
  for (const prefix of ["試験", "テスト", "人々", "｜試験", "| 試験"]) {
    const source = prefix + "《《段階》》";
    assert.deepEqual(parseNovelMarkup(source, true), [
      { type: "text", text: prefix },
      { type: "emphasis", text: "段階" }
    ]);
    assert.equal(removeNovelMarkup(source, true), prefix + "段階");
    assert.deepEqual(livePreview(source), emphasisMarks("段階"));
    assert.equal(source.match(NOVEL_RUBY_REGEXP), null);
    assert.deepEqual(source.match(KAKUYOMU_EMPHASIS_REGEXP), ["《《段階》》"]);
  }
  assert.equal(countNovelCharacters("試験《《段階》》", { excludeRuby: true, enableKakuyomuEmphasis: true }), 4);
});

test("カクヨム傍点がオフなら二重山括弧を原文のまま残す", () => {
  for (const source of ["試験《《段階》》", "｜試験《《段階》》", "試験《《》》"]) {
    assert.deepEqual(parseNovelMarkup(source, false), [{ type: "text", text: source }]);
    assert.deepEqual(livePreview(source, false), []);
    assert.equal(removeNovelMarkup(source, false), source);
    assert.equal(countNovelCharacters(source, { excludeRuby: true, enableKakuyomuEmphasis: false }), source.length);
  }
});

test("空の傍点に続く傍点を巻き込まない", () => {
  const source = "試験《《》》《《段階》》";
  assert.equal(source.match(NOVEL_RUBY_REGEXP), null);
  assert.deepEqual(source.match(KAKUYOMU_EMPHASIS_REGEXP), ["《《》》", "《《段階》》"]);
  assert.equal(removeNovelMarkup(source, true), "試験段階");
  assert.equal(countNovelCharacters(source, { excludeRuby: true, enableKakuyomuEmphasis: true }), 4);
  assert.deepEqual(livePreview(source), [["hide", "《《》》"], ...emphasisMarks("段階")]);
});

test("未閉じの傍点を残し、後続の正しい傍点だけを変換する", () => {
  for (const prefix of ["試験《《段階》の", "未完《《文", "試験《《段階》\n次の行の", "未完《《\r\n"]) {
    const source = prefix + "《《次》》";
    assert.deepEqual(parseNovelMarkup(source, true), [
      { type: "text", text: prefix },
      { type: "emphasis", text: "次" }
    ]);
    assert.equal(removeNovelMarkup(source, true), prefix + "次");
    assert.equal(countNovelCharacters(source, { excludeRuby: true, enableKakuyomuEmphasis: true }), prefix.length + 1);
    assert.deepEqual(livePreview(source), emphasisMarks("次"));
  }
});

test("カクヨム傍点は改行を越えず、途中にある正常なルビは変換する", () => {
  const source = "前《《未完\n漢字《かんじ》の文》》";
  assert.equal(removeNovelMarkup(source, true), "前《《未完\n漢字の文》》");
  assert.deepEqual(livePreview(source).filter(([kind]) => kind !== "hide"), [
    ["ruby", "漢字《かんじ》"], ["rt", "かんじ"]
  ]);
});

test("傍点の中のルビは閉じ括弧まで文字として扱い、外側のルビだけを装飾する", () => {
  for (const body of ["漢字《かんじ》", "｜かな《カナ》の文", "一《いち》二《に》"]) {
    const source = "《《" + body + "》》次《つぎ》";
    assert.deepEqual(parseNovelMarkup(source, true), [
      { type: "emphasis", text: body },
      { type: "ruby", base: "次", ruby: "つぎ" }
    ]);
    assert.equal(removeNovelMarkup(source, true), body + "次");
    assert.deepEqual(livePreview(source), [
      ...emphasisMarks(body),
      ["ruby", "次《つぎ》"], ["hide", "《"], ["rt", "つぎ"], ["hide", "》"]
    ]);
  }
});

test("表の末尾や単独行の半角パイプを次の行のルビ記号として消さない", () => {
  for (const prefix of ["| 見出し1 | 見出し2 |\n\n", "|\r\n", "|  \n", "| 前の行\n"]) {
    const source = prefix + "漢字《かんじ》";
    for (const enabled of [true, false]) {
      assert.deepEqual(parseNovelMarkup(source, enabled), [
        { type: "text", text: prefix },
        { type: "ruby", base: "漢字", ruby: "かんじ" }
      ]);
      assert.equal(removeNovelMarkup(source, enabled), prefix + "漢字");
      assert.equal(countNovelCharacters(source, { excludeRuby: true, enableKakuyomuEmphasis: enabled }), prefix.length + 2);
    }
  }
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

test("複数行にカクヨム傍点を挿入して除去すると空行や改行コードも元に戻る", async () => {
  const commands = await loadCommands();

  for (const newline of ["\n", "\r\n"]) {
    const original = ["試験", "", "段階", ""].join(newline);
    let selection = original;
    const editor = {
      getSelection: () => selection,
      getCursor: () => ({ line: 0, ch: 0 }),
      getLine: () => "",
      replaceSelection(text) { selection = text; }
    };
    commands.get("insert-japanese-novel-emphasis")(editor);
    assert.equal(selection, ["《《試験》》", "", "《《段階》》", ""].join(newline));
    assert.deepEqual(livePreview(selection), [...emphasisMarks("試験"), ...emphasisMarks("段階")]);
    commands.get("remove-japanese-novel-markup")(editor);
    assert.equal(selection, original);
  }
});

test("傍点の中のルビ風の文字列は空白マークの除外対象にしない", () => {
  const plugin = new Plugin();
  plugin.settings = { enableRubyRendering: true, enableKakuyomuEmphasis: true, showWhitespaceMarks: true };
  const state = EditorState.create({ doc: "《《｜あ　い《よみ》》》｜う　え《よみ》" });
  const view = { state, visibleRanges: [{ from: 0, to: state.doc.length }] };
  const { decorations } = plugin.createInvisiblesExtension().create(view);
  const cursor = decorations.iter();
  assert.equal(cursor.from, state.doc.toString().indexOf("　"));
  assert.equal(cursor.value.spec.class, "jnt-ws-full");
  cursor.next();
  assert.equal(cursor.value, null);
});

test("入力途中の傍点や改行をまたぐ読みをルビにしない", () => {
  for (const source of ["試験《《段階》", "試験《し\nけん》", "試験《し\r\nけん》", "試験《し\u2028けん》", "試験《し\u2029けん》"]) {
    assert.equal(source.match(NOVEL_RUBY_REGEXP), null);
    assert.equal(removeNovelMarkup(source, true), source);
  }
});

test("リンクの表示名の区切りをルビの半角パイプと誤認しない", () => {
  const moon = (source) => livePreview(source).filter(([kind]) => kind === "ruby" || kind === "rt");
  for (const link of ["[[人物/花子|花子]]", "[[人物/花子\\|花子]]", "![[a.png|100]]"]) {
    const source = `${link}と月《つき》`;
    assert.deepEqual(moon(source), [["ruby", "月《つき》"], ["rt", "つき"]], source);
    for (const enabled of [true, false]) {
      assert.equal(removeNovelMarkup(source, enabled), `${link}と月`);
    }
  }
});

test("表示名の中のルビを除去してもリンクの区切りを残す", () => {
  assert.equal(removeNovelMarkup("[[人物/花子|花子《はなこ》]]", true), "[[人物/花子|花子]]");
  assert.equal(removeNovelMarkup("[[人物/花子|《《花子》》]]", true), "[[人物/花子|花子]]");
});

test("リンクの外の半角パイプは従来どおりルビの範囲を示す", () => {
  assert.equal(removeNovelMarkup("|はな子《はなこ》", true), "はな子");
  assert.equal(removeNovelMarkup("|[[花子]]《はなこ》", true), "[[花子]]");
  assert.equal(removeNovelMarkup("[[閉じていない|はな子《はなこ》", true), "[[閉じていないはな子");
});

test("リンクの一部だけを選択してルビを除去しても、リンク先と区切りを変えない", () => {
  // « » は選択範囲
  for (const [source, expected] of [
    ["[[人物/«花子|花子]]と月《つき》»", "[[人物/花子|花子]]と月"],
    ["[[人物/花子«|花子《はなこ》]]»", "[[人物/花子|花子]]"],
    ["[[人物/«花子|花子《はなこ》»]]", "[[人物/花子|花子]]"],
    ["月《つき》と«鐘《かね》と[[人物/花子|花子《はなこ》»]]", "月《つき》と鐘と[[人物/花子|花子]]"],
    ["[[人物/花子|«花子《はなこ》»]]", "[[人物/花子|花子]]"],
    ["[[«月《つき》»|月]]", "[[月《つき》|月]]"],
    ["«[[月《つき》»|月]]", "[[月《つき》|月]]"],
    ["《《«漢字《かんじ》»》》", "《《漢字》》"],
    ["[[閉じていない«|はな子《はなこ》»", "[[閉じていないはな子"],
    ["«《《[[人物/花子|花子]]》》»", "[[人物/花子|花子]]"]
  ]) {
    const [before, selection, after] = source.split(/[«»]/);
    assert.equal(before + removeSelectedNovelMarkup(before, selection, after, true) + after, expected, source);
  }
});

test("二重括弧の間を含め、どこからどこまで選択しても内部リンクのリンク先と区切りを保つ", () => {
  for (const [target, rest] of [
    ["[[人物/花子|", "花子]]と月《つき》"],
    ["[[人物/花子|", "花子《はなこ》]]"],
    ["[[月《つき》|", "月]]"],
    ["[[月《つき》]]", "と星《ほし》"],
    ["![[資料《原本》.png|", "100]]と月《つき》"],
    ["[[人物/花子\\|", "花子]]と月《つき》"]
  ]) {
    const source = target + rest;
    for (let from = 0; from < source.length; from++) {
      for (let to = from + 1; to <= source.length; to++) {
        const before = source.slice(0, from);
        const selected = source.slice(from, to);
        const after = source.slice(to);
        const result = before + removeSelectedNovelMarkup(before, selected, after, true) + after;
        assert.ok(result.startsWith(target), before + "«" + selected + "»" + after + " → " + result);
      }
    }
  }
});

test("リンク先を保護しながら選択した表示名と本文のルビを除去する", () => {
  for (const enabled of [true, false]) {
    assert.equal(removeNovelMarkup("| [[人物\\|花子]]と月《つき》 |", enabled), "| [[人物\\|花子]]と月 |");
    assert.equal(removeNovelMarkup("月《[[月]]》", enabled), "月《[[月]]》");
    assert.equal(removeNovelMarkup("[[月《つき》]]と星《ほし》", enabled), "[[月《つき》]]と星");
    assert.equal(removeSelectedNovelMarkup("[", "[人物/花子|花子]]と月《つき》", "", enabled), "[人物/花子|花子]]と月");
    assert.equal(removeSelectedNovelMarkup("", "[[人物/花子|花子《はなこ》]", "]", enabled), "[[人物/花子|花子]");
    assert.equal(removeSelectedNovelMarkup("[", "[月《つき》]]\n星《ほし》と[[人物|花子《はなこ》]", "]", enabled),
      "[月《つき》]]\n星と[[人物|花子]");
  }
});

test("Markdown形式のノートリンクでは表示名と本文だけからルビ・傍点を除去する", () => {
  for (const enabled of [true, false]) {
    assert.equal(removeNovelMarkup("[月《つき》](月《つき》.md)", enabled), "[月](月《つき》.md)");
    assert.equal(removeNovelMarkup("[月《つき》](月《つき》.md)[[星《ほし》|星《ほし》]]と空《そら》", enabled),
      "[月](月《つき》.md)[[星《ほし》|星]]と空");
    assert.equal(removeNovelMarkup('[月《つき》](<資料/月《つき》.md> "夜《よる》")', enabled),
      '[月](<資料/月《つき》.md> "夜")');
    assert.equal(removeNovelMarkup("[月](月《つき》.md)[星](星《ほし》.md)", enabled),
      "[月](月《つき》.md)[星](星《ほし》.md)");
    assert.equal(removeSelectedNovelMarkup("[[人物/", "花子|花子《はなこ》]]\n[月《つき》](月《つき》", ".md)", enabled),
      "花子|花子]]\n[月](月《つき》");
  }
  assert.equal(removeNovelMarkup("[《《星》》](#《《星》》)", true), "[星](#《《星》》)");
  assert.equal(removeNovelMarkup('[章《しょう》](<#第1章 章《しょう》> "夜《よる》")と月《つき》', true),
    '[章](<#第1章 章《しょう》> "夜")と月');
  assert.equal(removeNovelMarkup("[《《星》》](../《《星》》.MD#夜《よる》)", true), "[星](../《《星》》.MD#夜《よる》)");
});

test("Markdown形式のノートリンクを途中から選択してもリンク先を保つ", () => {
  for (const path of ["月《つき》.md", "人物/花子《はなこ》.md#見出し", "資料(旧)/月《つき》.md", "月\\(資料\\)《つき》.md",
    "#章《しょう》", "#第1章%20(旧)《きゅう》"]) {
    const source = "[月《つき》](" + path + ")と星《ほし》";
    for (let from = 0; from < source.length; from++) {
      for (let to = from + 1; to <= source.length; to++) {
        const before = source.slice(0, from);
        const selected = source.slice(from, to);
        const after = source.slice(to);
        for (const enabled of [true, false]) {
          const result = before + removeSelectedNovelMarkup(before, selected, after, enabled) + after;
          assert.ok(result.includes("](" + path + ")"), before + "«" + selected + "»" + after + " → " + result);
        }
      }
    }
  }
});

test("外部URL・画像・ノート以外のファイル・複数行・未完のリンクでは従来の除去動作を保つ", () => {
  for (const source of [
    "[月](https://example.com/月《つき》.md)",
    "[月](<https://example.com/月《つき》.md>)",
    "[月](//example.com/月《つき》.md)",
    "![月](月《つき》.md)",
    "[月](月《つき》.pdf)",
    "[月](月《つき》.pdf#参照.md)",
    "![月](#月《つき》)",
    "[月](\n月《つき》.md)",
    "[月][参照]\n[参照]: 月《つき》.md",
    "[月](月《つき》.md",
    "\\[月](月《つき》.md)"
  ]) {
    assert.equal(removeNovelMarkup(source, true), source.replace("《つき》", ""), source);
  }
});

test("見出しも一緒に選択してルビを除去したら、同じノートの見出しへのリンクを合わせる", async () => {
  const commands = await loadCommands();

  // « » は選択範囲
  for (const [marked, expected] of [
    ["«[章《しょう》](#章《しょう》)\n# 章《しょう》\n»", "[章](#章)\n# 章\n"],
    ["«[[#章《しょう》|章《しょう》]]と[[#章《しょう》]]\n# 章《しょう》\n»", "[[#章|章]]と[[#章]]\n# 章\n"],
    ["«| [[#章《しょう》\\|章]] |\n\n# 章《しょう》»", "| [[#章\\|章]] |\n\n# 章"],
    ["«[a](#第1章%20(旧)｜きゅう《九》)\n[b](<#第1章 (旧)｜きゅう《九》> \"夜《よる》\")\n# 第1章 (旧)｜きゅう《九》»",
      "[a](#第1章%20(旧)きゅう)\n[b](<#第1章 (旧)きゅう> \"夜\")\n# 第1章 (旧)きゅう"],
    ["«[[#章《しょう》#節《せつ》]]\n# 章《しょう》\n## 節《せつ》»", "[[#章#節]]\n# 章\n## 節"],
    // 見出しの一部だけのルビを外したときも、実際の見出しに合わせる
    ["# 月《つき》と«星《ほし》\n[[#月《つき》と星《ほし》]]»", "# 月《つき》と星\n[[#月《つき》と星]]"],
    // 見出しが選択範囲の外なら、リンク先は変えない
    ["«[章《しょう》](#章《しょう》)»\n# 章《しょう》", "[章](#章《しょう》)\n# 章《しょう》"],
    ["# 章《しょう》\n«[[#章《しょう》]]\n# 章《しょう》»", "# 章《しょう》\n[[#章《しょう》]]\n# 章"],
    ["«[[#章《しょう》#節《せつ》]]\n# 章《しょう》»\n## 節《せつ》", "[[#章#節《せつ》]]\n# 章\n## 節《せつ》"],
    // 別のノートの見出し、見出しのないリンク、選択範囲の外のリンクは変えない
    ["«[a](他.md#章《しょう》)[[他#章《しょう》]][[#無《む》]]\n# 章《しょう》»",
      "[a](他.md#章《しょう》)[[他#章《しょう》]][[#無《む》]]\n# 章"],
    ["[[#章《しょう》]]\n«# 章《しょう》»", "[[#章《しょう》]]\n# 章"],
    ["«# 章《しょう》\n[[#章《»しょう》]]", "# 章\n[[#章《しょう》]]"]
  ]) {
    const [before, selection, after] = marked.split(/[«»]/);
    const source = before + selection + after;
    const doc = EditorState.create({ doc: source }).doc;
    let result;
    commands.get("remove-japanese-novel-markup")({
      getValue: () => source,
      getSelection: () => selection,
      getCursor: (side) => {
        const offset = side === "from" ? before.length : before.length + selection.length;
        const line = doc.lineAt(offset);
        return { line: line.number - 1, ch: offset - line.from };
      },
      getLine: (line) => doc.line(line + 1).text,
      posToOffset: ({ line, ch }) => doc.line(line + 1).from + ch,
      replaceSelection: (text) => { result = before + text + after; }
    });
    assert.equal(result, expected, marked);
  }
});
