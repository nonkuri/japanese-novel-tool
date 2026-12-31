# Japanese Novel Tool

An Obsidian plugin for writing novels in Japanese. It renders Japanese paragraph
indentation correctly, displays ruby (furigana) and emphasis dots written in the
Kakuyomu / Aozora Bunko / Narou notations, and counts characters the way Japanese
prose is usually counted. It also inserts timestamps and shows a floating table of
contents while you scroll.

**日本語のドキュメントは [こちら](#日本語) にあります。**

## Features

- Correct display of Japanese indentation written with a leading full-width space
- Optional visualization of whitespace and line breaks in the editor
- Ruby (furigana) and emphasis dots, rendered in both Reading view and Live Preview
- Commands to insert and remove ruby and emphasis markup
- Copy the heading section under the cursor to the clipboard
- Character counting tuned for Japanese prose, in the status bar and next to headings
- Timestamps: type `@now`, `@td`, or `@tm` and pick a format
- A floating table of contents that appears while you scroll
- Highlighting of the pane you are editing in, so split views stay easy to tell apart

## Installation

1. Open **Settings → Community plugins** in Obsidian.
2. Select **Browse** and search for **Japanese Novel Tool**.
3. Select **Install**, then enable the plugin.

## Usage

### Indentation

Japanese paragraphs are indented with a full-width space (`　`) at the start of the
line. Obsidian's default wrapping misaligns the lines that follow; this plugin
adjusts the display so the indentation stays consistent in Reading view as well as
in Live Preview and Source mode.

### Ruby (furigana)

```markdown
漢字《かんじ》
｜任意の本文《にんいのほんぶん》
|半角パイプも使用可能《はんかくぱいぷもしようかのう》
```

The `漢字《かんじ》` form can be used when the base text consists only of kanji. When
the base text contains kana or symbols, mark its range explicitly with `｜` or `|`.
The half-width pipe `|` only applies within the same line, so a table's closing
pipe cannot become part of a ruby annotation on the next line.

### Emphasis dots

Aozora Bunko / Narou style, which is really ruby:

```markdown
｜重要《﹅﹅》
```

Kakuyomu style, rendered with `text-emphasis`:

```markdown
《《重要》》
試験《《段階》》
```

In the second example, only `段階` gets emphasis dots. If Kakuyomu emphasis is
disabled, the double brackets remain visible and count as part of the text.

Each pair of Kakuyomu marks must be on one line. For a multi-line selection,
`Insert emphasis marks` wraps each nonempty line separately. An unfinished pair
stays visible. Inside a complete pair, ruby markup is displayed as literal text.
An empty pair `《《》》` is visible while editing the line and counts as zero characters
when markup is excluded.

### Commands

| Command | Description |
| --- | --- |
| `Insert ruby` | Wraps the selection as `｜selection《》`. With no selection, inserts `｜《》`. |
| `Insert emphasis marks` | Adds emphasis markup to the selection, in the format chosen in the settings. |
| `Remove ruby and emphasis marks from selection` | Strips ruby and emphasis markup from the selection, keeping the base text. |
| `Copy current section (with heading)` | Copies the heading section the cursor is in, including the heading line, to the clipboard. Nested sub-sections are included. |
| `Copy current section (without heading)` | The same, but excludes the heading line itself. |

The removal command preserves wiki link targets, and in single-line Markdown links it
preserves paths to local `.md` notes and links to headings in the same note
(`[text](#heading)`), even when only part of the link is selected. For example,
`[月《つき》](月《つき》.md)` becomes `[月](月《つき》.md)`. This protection for
Markdown links excludes external URLs, images, multiline links, and reference links.
It also excludes links whose text contains square brackets, such as `[Part [1]](note.md)`,
and links with an unpaired parenthesis in the title, such as `[text](note.md "a (b")`.

If the selection also contains the heading that a same-note link (`[[#heading]]` or
`[text](#heading)`) points to, the link is updated to match the heading. Links outside
the selection are never changed, so select the whole note when removing ruby from a
heading that is linked from elsewhere in the note. Links from other notes to that
heading (such as `[[note#heading]]`) are not updated even then, and will no longer
reach the heading; fix them by hand.

In a file with no headings, both copy commands copy the whole document. If the file
has headings but the cursor sits before the first one, the text from the beginning
of the file up to that heading is copied.

### Timestamps

Type one of the following in the editor to open a list of formats. Choose one with
the arrow keys and press Enter; Esc leaves the text as typed.

| Input | Inserts |
| --- | --- |
| `@now` | The current date and time |
| `@td` | Today's date |
| `@tm` | The current time |

Each input offers formats that use Japanese numerals, including times with
午前 or 午後, month and day without the year, and Japanese era dates.
You can also add an English weekday to a date (`2026-12-31 (Thu)`) or use a
12-hour time with AM or PM (`2:05 PM`).
After you insert a timestamp, that format appears first the next time you use
that input. Previously used formats follow in order of most recent use, then
unused formats appear in their default order. Each input has its own history.
The inputs also work next to Japanese text, but not when half-width letters or
digits touch them, so email addresses and words like `@nowhere` are left alone.

### Floating table of contents

While you scroll a note, its headings appear on top of the text with the current one
marked, in both the editor and Reading view. The list disappears shortly after you
stop scrolling. Move the mouse over it to keep it open, and click a heading to jump
there; the text cursor stays where it was.

By default the list appears at the top right of the pane. It can also appear in
another corner, halfway down either side, or next to the mouse pointer. In the last
case it stays where it first appeared until it closes, and falls back to the top
right when the pointer is outside the pane or you scroll by touch.

It does not open in notes without headings, or for scrolling caused by typing,
opening a note, or switching between editing and reading.

### Character count

Characters are counted rather than words. The count is shown in the status bar, and
optionally next to each heading for the section it introduces. By default whitespace,
line breaks, ruby and emphasis control characters, Obsidian callouts, Markdown
comments, and frontmatter (properties) are excluded from the count.

When callout exclusion is enabled, editing a callout's title or body also leaves
the per-heading count unchanged. Ordinary blockquotes are still counted.

When text is selected, the status bar counts only the selection. Selecting the whole
note gives the same count as selecting nothing. If you select just part of the
frontmatter in Source mode, that part is counted.

## Settings

The settings tab is grouped into seven sections:

- **Indentation** — turn the indentation display on or off
- **Visualization** — show marks for full-width spaces, tabs, and line breaks
- **Ruby** — enable ruby and emphasis rendering, choose the Kakuyomu emphasis form,
  set the ruby size ratio, and pick the format and character used when inserting
  emphasis dots
- **Timestamps** — turn the `@now` / `@td` / `@tm` suggestions on or off
- **Floating table of contents** — turn it on or off, choose one of six fixed
  positions or next to the mouse pointer, and set how long it stays after scrolling stops
- **Active pane** — outline the pane you are editing in, highlight the line the
  cursor is on, pick the accent color, and optionally limit all of this to split
  layouts
- **Character count** — enable the status bar and per-heading counts, set a prefix
  and suffix, and choose what is excluded from the count

The Japanese section below documents every option with its default value.

## Privacy

This plugin makes no network requests. It reads notes only through the Obsidian API
in order to count characters, render markup, and list headings, and it stores
nothing but its own settings, which include the timestamp formats you picked
recently. The two "Copy current section" commands write to the system clipboard when
you run them; the plugin never reads the clipboard.

## License

[MIT](LICENSE)

---

# 日本語

Obsidianで日本語小説を書くための補助プラグインです。

次の機能をまとめて提供します。

- 日本語の行頭全角空白による字下げを適切に表示
- 空白と改行の可視化（オプション）
- カクヨム/青空文庫/小説家になろう系のルビと傍点表示
- ルビと傍点の挿入コマンド
- 見出しセクション単位のクリップボードコピー
- 日本語小説向けの文字数カウント
- `@now` などの入力による日時・日付・時刻の挿入
- スクロール中だけ表示されるフローティング目次
- 編集中のペインの強調（分割表示でどちらを編集しているかを見分けやすくする）

## インストール

1. Obsidianで「設定」→「コミュニティプラグイン」を開きます。
2. 「閲覧」を選び、`Japanese Novel Tool` を検索します。
3. 「インストール」を選び、プラグインを有効化します。

## 使い方

### 字下げ

行頭に全角スペースを入れた日本語の字下げを、できるだけ正しく表示します。
Live Preview / Source modeでは、Obsidian標準の折り返し字下げによるずれを抑えるCSSを適用します。

### 空白と改行の可視化

エディタ（Live Preview / Source mode）で、空白と改行を薄い色のマークとして表示できます。どちらも既定ではオフです。

- 全角スペース: `□`
- タブ: `→`
- 改行: 行末に `↵`（禁則処理と同様にぶら下げ表示され、マークだけが次の行へ送られることはありません）

### アクティブなペインの強調

エディタを分割しているとき、いま編集しているペインを見分けやすくします。

- ペインの枠線（または左端のバー）をアクセント色で表示します。Live Preview / Source mode / Reading viewのいずれでも表示され、サイドバーや検索欄にフォーカスが移っても、最後に編集していたペインを強調したままにします。
- キーボード入力を受け取っているエディタで、カーソルのある行の背景を強調できます（既定ではオフ）。

強調色は次から選べます。いずれもObsidianのテーマ変数なので、テーマとライト/ダークの切り替えに追従します。

| 選択肢       | 変数                     | 挙動                                       |
| --------- | ---------------------- | ---------------------------------------- |
| アクセント（既定） | `--interactive-accent` | 「設定 → 外観 → アクセントカラー」で選んだ色に追従します。         |
| リンク色      | `--text-accent`        | 同じくアクセントカラーに追従し、本文中のリンクと同じ色になります。         |
| 赤/オレンジ/黄/緑/シアン/青/紫/ピンク | `--color-red` など       | 色相は固定で、ライト/ダークで明度が切り替わります。アクセントカラーには追従しません。 |

既定では、表示中のエディタが2つ以上あるときだけ強調します。単一ペインでも常に強調したい場合は「分割しているときだけ強調」をオフにしてください。

### ルビ

次の書式のルビをレンダリングして表示します。

```markdown
漢字《かんじ》
｜任意の本文《にんいのほんぶん》
|半角パイプも使用可能《はんかくぱいぷもしようかのう》
```

`漢字《かんじ》` 形式は、ルビ対象が漢字のみで構成される場合に使えます。ひらがなや記号を含む語句にルビを振る場合は、`｜` または `|` で対象範囲を明示してください。

表の行末にある `|` が次の行のルビに含まれないよう、半角の `|` は同じ行の中だけで有効です。

### 傍点

青空文庫・小説家になろう系の傍点（実体はルビ）:

```markdown
｜重要《﹅﹅》
```

カクヨム形式の傍点（text-emphasis）:

```markdown
《《重要》》
試験《《段階》》
```

2行目では「段階」だけに傍点が付きます。「カクヨム形式の傍点」をオフにすると、`試験《《段階》》` は括弧も含めてそのまま表示され、文字数にも括弧が含まれます。

カクヨム形式の傍点は1行ごとに指定します。複数行を選択して `Insert emphasis marks` を実行すると、空行を除いて各行が個別に囲まれます。

- 閉じ忘れた `《《` はそのまま表示し、後続の正しい傍点は通常どおり表示します。
- ルビと傍点は同時には適用しません。`《《漢字《かんじ》》》` では、`漢字《かんじ》` 全体に傍点が付き、内側のルビ記法は文字として残ります。
- 空の `《《》》` は行の編集中だけ表示します。既定の文字数カウントでは0文字として扱います。

### タイムスタンプ

エディタで次の文字を入力すると、形式の候補が表示されます。カーソルキーで選び、Enterで挿入します。Escで閉じると、入力した文字がそのまま残ります。

| 入力 | 挿入される内容 | 形式の例 |
| --- | --- | --- |
| `@now` | 現在の日時 | `2026-12-31 14:05`、`2026年12月31日（木） 14:05`、`令和8年12月31日 14時05分`、`二〇二六年十二月三十一日 十四時五分`、`二〇二六年十二月三十一日 午後二時五分`、`令和八年十二月三十一日 十四時五分`、`2026-12-31 (Thu) 14:05`、`2026-12-31 2:05 PM` |
| `@td` | 今日の日付 | `2026-12-31`、`2026年12月31日`、`12月31日`、`二〇二六年十二月三十一日`、`十二月三十一日`、`令和八年十二月三十一日`、`2026-12-31 (Thu)` |
| `@tm` | 現在の時刻 | `14:05`、`14:05:09`、`14時05分`、`午後2時05分`、`十四時五分`、`午後二時五分`、`2:05 PM` |

- 選んで挿入した形式は、次回の候補の先頭に表示されます。以前に使った形式は最後に選んだ順で続き、未使用の形式はその後に既定順で並びます。履歴は `@now`・`@td`・`@tm` ごとに保存します。
- 日本語の直後や直前でも使えます。メールアドレスや `@nowhere` のように、前後に半角英数字が続くときは反応しません。

### フローティング目次

ノートをスクロールしている間だけ、見出しの一覧を本文に重ねて表示し、現在位置の見出しを強調します。スクロールを止めると自動で消えます。Live Preview / Source mode / Reading viewのいずれでも使えます。

- 目次の上でマウスを動かすと、離れるまで表示したままになります。
- 見出しをクリックするとその位置へ移動します。文字カーソルの位置は変わりません。
- 表示場所は、右上（既定）・右中央・右下・左上・左中央・左下・マウスポインタの近くから選べます。
- 「マウスポインタの近く」では、スクロールを始めたときのポインタの横に表示し、消えるまで動きません。ポインタがペインの外にあるときやタッチ操作のときは、右上に表示します。
- 文字の入力、ノートを開いたとき、編集とReading viewの切り替えに伴う自動スクロールでは表示しません。
- 見出しのないノートでは表示しません。

## コマンド

Obsidianのコマンドパレットから次のコマンドを使えます。

| コマンド                                            | 内容                                        |
| ----------------------------------------------- | ----------------------------------------- |
| `Insert ruby`                                   | 選択範囲を `｜選択範囲《》` で囲みます。未選択時は `｜《》` を挿入します。 |
| `Insert emphasis marks`                         | 設定した形式で選択範囲に傍点記法を挿入します。                   |
| `Remove ruby and emphasis marks from selection` | 選択範囲の本文を残して、ルビ・傍点の記法を取り除きます。              |
| `Copy current section (with heading)`           | カーソルが属する見出しセクションを、見出し行を含めてクリップボードにコピーします。配下の小見出しも含みます。 |
| `Copy current section (without heading)`        | 同上ですが、カーソルが属する見出し行だけを除いてコピーします。配下の小見出しは含みます。 |

ルビ・傍点の除去では、ウィキリンクと1行の Markdown 形式の内部リンク（`[表示名](ファイル名.md)` と、同じノートの見出しへの `[表示名](#見出し)`）で、リンク先を保持します。リンクの一部だけを選択した場合も同じです。

たとえば `[月《つき》](月《つき》.md)` 全体を選択して除去すると、表示名のルビだけが外れ、`[月](月《つき》.md)` になります。Markdown形式の外部URL、画像、複数行リンク、参照形式のリンクは保護の対象外です。`[第1章[改]](ファイル名.md)` のように表示名に `[ ]` を含むリンクと、`[表示名](ファイル名.md "夜(1")` のようにタイトルの括弧が対になっていないリンクも対象外で、リンク先のルビ・傍点記法も取り除かれます。

同じノートの見出しへのリンク（`[[#見出し]]` と `[表示名](#見出し)`）は、その見出しも一緒に選択していれば、ルビを外した後の見出しに合わせて書き換えます。選択範囲の外にあるリンクは変更しません。同じノートのほかの場所からリンクしている見出しのルビを外すときは、ノート全体を選択してください。

別のノートからその見出しへのリンク（`[[ノート名#見出し]]` など）は、ノート全体を選択しても書き換えません。見出しのルビ・傍点を外すと、そのリンクからは見出しへ移動できなくなるので、手動で直してください。

見出しセクションのコピーは、カーソル位置に応じて対象が変わります。

- 見出しが1つもないファイルでは、どちらのコマンドでも**全文**をコピーします。
- 見出しはあるが、カーソルが最初の見出しより前（前文）にある場合は、**先頭から最初の見出しの直前まで**をコピーします。

## 設定

設定画面は次の7グループに分かれています。

### 字下げ

| 設定         | 既定値 | 説明                        |
| ---------- | --- | ------------------------- |
| 日本語の字下げを表示 | オン  | 行頭の全角スペースによる字下げを適切に表示します。 |

### 可視化

| 設定     | 既定値 | 説明                                  |
| ------ | --- | ----------------------------------- |
| 空白を可視化 | オフ  | エディタで全角スペース・タブにマークを表示します。           |
| 改行を可視化 | オフ  | エディタで行末に改行マーク（↵）を表示します。             |

### ルビ

| 設定        | 既定値   | 説明                                              |
| --------- | ----- | ----------------------------------------------- |
| ルビと傍点を表示  | オン    | ルビと傍点記法を表示用HTML/Decorationへ変換します。               |
| カクヨム形式の傍点 | オン    | `《《本文》》` を傍点として扱います。                            |
| ルビサイズ比率   | `0.5` | 本文サイズに対するルビ文字サイズの比率です。指定できる範囲は `0.1` から `1` です。 |
| 傍点挿入形式    | カクヨム  | `Insert emphasis marks` で使う挿入形式です。              |
| 傍点文字      | `﹅`   | 青空文庫・なろう形式で挿入する傍点文字です。                          |

青空文庫・なろう形式で傍点を挿入する場合、傍点文字は対象となる文字の数だけ繰り返されます。

例:

```markdown
｜重要《﹅﹅》
```

### タイムスタンプ

| 設定 | 既定値 | 説明 |
| --- | --- | --- |
| タイムスタンプの入力候補を表示 | オン | `@now`・`@td`・`@tm` の入力時に形式の候補を表示します。 |

### フローティング目次

| 設定 | 既定値 | 説明 |
| --- | --- | --- |
| スクロール中に目次を表示 | オン | スクロールしている間だけ目次を表示します。 |
| 目次の表示場所 | 右上 | 右上・右中央・右下・左上・左中央・左下・マウスポインタの近くから選べます。 |
| 目次が消えるまでの時間 | `1.5` | スクロールを止めてから消えるまでの秒数です。`0.5`〜`5` を指定できます。 |

### アクティブなペイン

| 設定             | 既定値 | 説明                                                              |
| -------------- | --- | --------------------------------------------------------------- |
| アクティブなペインを強調   | オン  | 編集対象のペインに枠線またはバーを表示します。                                           |
| 強調スタイル         | 枠線  | `枠線` はペイン全体を囲み、`左端のバー` は左端だけを細く塗ります。                              |
| 強調色            | アクセント | 枠線・バー・カーソル行に使う色です。下の一覧から選べます。                                    |
| 枠線の太さ          | `2`  | 「枠線」スタイルのときの線の太さ（px）です。`1`〜`8` を指定できます。                            |
| 左端のバーの太さ       | `4`  | 「左端のバー」スタイルのときのバーの太さ（px）です。`1`〜`16` を指定できます。                       |
| カーソル行を強調       | オフ  | フォーカス中のエディタで、カーソルのある行に背景色を付けます。                                   |
| 分割しているときだけ強調   | オン  | 表示中のエディタが2つ以上のときだけ、上の強調を有効にします。                                   |

### 文字数カウント

| 設定                    | 既定値  | 説明                                  |
| --------------------- | ---- | ----------------------------------- |
| 文字数を表示                | オン   | ステータスバーに文字数を表示します。                  |
| 接頭辞                   | 空    | ステータスバーの文字数の前に表示する文字列です。            |
| 接尾辞                   | `文字` | ステータスバーの文字数の後に表示する文字列です。            |
| 見出し横にセクション文字数を表示      | オン   | 各見出しから次の同じ階層以上の見出しまでを数え、見出し横に表示します。 |
| 空白を数えない               | オン   | 空白を文字数から除外します。                      |
| 改行を数えない               | オン   | 改行を文字数から除外します。                      |
| ルビと傍点の記法を数えない         | オン   | ルビや傍点の制御文字を除外し、本文部分を数えます。           |
| ObsidianのCalloutを数えない | オン   | Calloutブロックを文字数から除外します。             |
| Markdownコメントを数えない     | オン   | `%% コメント %%` を文字数から除外します。           |
| フロントマターを数えない          | オン   | ノート先頭のフロントマター（プロパティ）を文字数から除外します。    |
| 見出しを文字数から除外           | オフ   | 見出し行を文字数から除外します。                    |
| Markdown制御文字を除外       | オフ   | 見出し記号、強調記号、リンク記法などを表示に近い形で数えます。     |

## 文字数カウントの仕様

文字数カウントは日本語小説向けに、単語数ではなく文字数を数えます。

既定では次を数えません。

- 空白
- 改行
- ルビ/傍点の制御文字
- Obsidian Callout
- Markdownコメント
- フロントマター（プロパティ）

テキストを選択しているときは、ステータスバーに選択範囲の文字数だけを表示します。ノート全体を選択した場合は、選択していないときと同じ文字数になります。Source modeでフロントマターの一部だけを選択した場合は、その部分を数えます。

「フロントマターを数えない」をオフにすると、プロパティ名と値、前後の `---` もステータスバーの文字数に含めます。見出し横の文字数には、設定にかかわらず含まれません。

見出し横のセクション文字数は、次の同じ階層または上位階層の見出しまでを対象にします。

「ObsidianのCalloutを数えない」がオンの場合、Calloutのタイトルや本文を編集しても、見出し横の文字数には加算・減算されません。通常の引用ブロックはカウント対象です。

```markdown
# 第一章

## 一

本文...

## 二

本文...
```

この場合、`## 一` は次の `## 二` まで、`# 第一章` は章全体を数えます。

## 注意事項

- 見出し構造を大きく変更した直後は、表示更新まで少し遅れることがあります。
- ふつうの本文とルビ以外の編集（リンク、コメント、引用、コピペや置換など）では、正確性を優先し、入力が止まってから見出しカウントを再構築します。
- ルビ入力中の行は、入力の軽さを優先して一時的に装飾を外します。カーソルを移動すると再表示されます。
- 字下げ表示はObsidianのMarkdownレンダリング結果に依存します。行頭の全角スペースだけを編集した直後は、ノートを開き直すと反映されやすい場合があります。

## 参考にしたプラグイン

- [Jisage](https://github.com/Telehakke/jisage-japanese-indentation)
- [Japanese Novel Ruby](https://github.com/k-quels/japanese-novel-ruby)
- [Better Word Count](https://github.com/lukeleppan/better-word-count)



## 免責事項

本プラグインは現状のまま提供されます。作者は、本プラグインの使用または使用不能によって生じたいかなる損害についても責任を負いません。

本プラグインの動作について正確性や完全性を保証するものではありません。利用者の責任においてご使用ください。

本プラグインは予告なく仕様変更、更新、公開停止される場合があります。


## ライセンス

[MIT License](LICENSE)


## 変更履歴

### [0.1.14] - 2026-12-31

- `@now` と `@tm` に漢数字の時刻を追加。24時間表記（`十四時五分`）と午前・午後つき（`午後二時五分`）を選べます
- `@td` に年を省いた漢数字の月日（`十二月三十一日`）、`@td` と `@now` に漢数字の和暦（`令和八年十二月三十一日`）を追加
- `@now` と `@td` に英語の曜日つき（`2026-12-31 (Thu)`）、`@now` と `@tm` に AM・PM つきの12時間表記（`2:05 PM`）を追加

### [0.1.13] - 2026-12-31

- `@now`（現在の日時）・`@td`（今日の日付）・`@tm`（現在の時刻）を入力し、形式を選んで挿入するタイムスタンプ機能を追加。最近選んだ形式を優先して表示します
- スクロール中だけ表示されるフローティング目次を追加。表示場所（ペインの隅・端の中央・マウスポインタの近く）と消えるまでの時間を設定できます
- ノート先頭のフロントマター（プロパティ）の最後の行が見出しとして扱われ、見出し横の文字数やセクションのコピー範囲がずれる不具合を修正
- 「フロントマターを数えない」設定を追加（既定はオン）。フロントマターのあるノートでは、ステータスバーの文字数がこれまでより少なくなります
- テキストを選択・解除しても、編集するかノートを切り替えるまでステータスバーの文字数が変わらない不具合を修正
- `[[人物/花子|花子]]と月《つき》` のように、表示名を付けたリンクとルビが同じ行にあると、ライブプレビューでルビが余分な範囲に付く不具合を修正。同じ行でルビと傍点の除去を行うと、リンクの一部だけを選択した場合も含めてリンクの `|` が消える不具合と、文字数のずれも修正。表示名がないウィキリンクでもリンク先を保持します
- ルビ・傍点の除去時に、1行の Markdown 形式の内部リンクで `.md` ファイル名や、同じノートの見出しへのリンク先（`#見出し`）に含まれるルビ・傍点記法まで消える不具合を修正。見出しも一緒に選択した場合は、同じノートの見出しへのリンクを、ルビを外した後の見出しに合わせます
- ルビの読み・コメント・リンク先などを編集したときに、数えないはずの文字が見出し横の文字数に加算・減算される不具合を修正。Markdown制御文字を除外する場合の、傍点付きの番号や複数行リンクの集計も修正

### [0.1.12] - 2026-12-26

- 閉じ忘れた `《《` が後続の傍点や次の行を巻き込む不具合を修正
- ライブプレビューとリーディングビューで傍点の範囲を統一し、内側のルビ記法は文字として表示するように変更
- 空の `《《》》` は行の編集中だけ表示し、既定の文字数カウントでは0文字として扱うように統一
- 表の行末の半角パイプが次の行のルビに取り込まれ、記法の除去時に消える不具合を修正
- カクヨム形式の傍点を1行単位に変更。複数行への挿入時は空行を除いて各行を個別に囲み、既存の改行をまたぐ記法は括弧を残して表示

### [0.1.11] - 2026-12-26

- 漢字の直後にあるカクヨム形式の傍点をルビと誤認し、ライブプレビューとリーディングビューで表示が崩れる不具合を修正（[#1](https://github.com/nonkuri/japanese-novel-tool/issues/1)）
- `試験《《段階》》` の記法を除去したときに「段階」が消える不具合と、文字数の誤集計を修正
- 「カクヨム形式の傍点」がオフの場合は、二重山括弧を含む原文を維持

### [0.1.10] - 2026-09-20

- 「ObsidianのCalloutを数えない」がオンでも、Callout内の編集が見出し横の文字数に加算・減算される不具合を修正
- Calloutのタイトル・本文の編集、除外設定のオン・オフ、通常の引用と本文のカウントを確認する回帰テストを追加

### [0.1.9] - 2026-08-30

- 分割表示でどのペインを編集しているか分かるように、アクティブなペインの強調を追加
  - 強調スタイル（枠線 / 左端のバー）、強調色、太さを設定できます
  - カーソル行の強調を追加（既定はオフ）
  - 既定では、表示中のエディタが2つ以上あるときだけ強調します

### [0.1.8] - 2026-08-18

- コミュニティプラグインの自動レビューの指摘に対応（挙動の変更なし）
  - DOM生成をObsidianの `createSpan` / `createEl` / `createFragment` に統一
  - ビルド設定の `builtin-modules` 依存を Node 標準の `node:module` に置き換え
  - 正規表現内の全角スペースをエスケープ表記に変更、不要なエスケープを削除
  - 設定の読み込みに型を付与、未使用の定数を削除

### [0.1.7] - 2026-08-18

- READMEに英語のドキュメント（機能概要・インストール・使い方・設定・プライバシー）を追加

### [0.1.6] - 2026-08-18

- Obsidianコミュニティプラグイン申請に向けてリポジトリを整備
  - MITライセンスの `LICENSE` を追加
  - 設定画面の見出しをObsidian標準の見出し表示に変更
  - プラグインを無効化したときにルビサイズ用のCSS変数を後始末するよう修正

### [0.1.5] - 2026-08-10

- 行末の改行マーク（↵）を禁則処理のぶら下げ表示に変更
  - 行が右端まで埋まったときに、改行マークだけが次の行へ折り返されてしまう問題を修正

### [0.1.4] - 2026-06-25

- 見出しセクションのコピーコマンドの対象範囲を拡張
  - 見出しが1つもないファイルでは全文をコピー
  - カーソルが最初の見出しより前（前文）にある場合は、先頭から最初の見出しの直前までをコピー

### [0.1.3] - 2026-06-23

- カーソルが属する見出しセクションをクリップボードにコピーするコマンドを追加
  - `Copy current section (with heading)`（見出し行を含む）
  - `Copy current section (without heading)`（見出し行を除く）
  - いずれも配下の小見出しを含めてコピーします

### [0.1.2] - 2026-06-10

- 空白（全角スペース・タブ）と改行を可視化する機能を追加（それぞれ設定でオン/オフ可能、既定はオフ）

### [0.1.1] - 2026-06-10

- 長文ファイルでの動作速度を改善
  - ルビ/傍点の解析処理を書き換え、文字数カウントを大幅に高速化
  - 編集中のキー入力ごとに全文を再解析していた見出しカウント処理を、変更行のみの差分処理に変更
  - ファイルを開く・ペインを切り替えるたびに全エディタの表示を再構築していた処理を軽量化
- 複数行テキストの行頭にあるルビで、直前のテキストが文字数カウントやプレビューから失われる不具合を修正

### [0.1.0] - 2026-06-09

- Initial release
