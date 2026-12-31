# CLAUDE.md

Obsidian 用の日本語小説執筆補助プラグイン。字下げ表示、ルビ・傍点のレンダリング、文字数カウント、タイムスタンプ入力、フローティング目次を提供する。

## 構成

| パス | 役割 |
| --- | --- |
| `src/main.ts` | プラグイン本体。CodeMirror の ViewPlugin / Decoration、Reading view の後処理、コマンド登録 |
| `src/parser.ts` | ルビ・傍点記法（`｜漢字《ふりがな》` / `《《傍点》》`）の解析 |
| `src/headingLinks.ts` | ルビ・傍点の除去で変わった見出しに、同じノートの見出しリンクを合わせる |
| `src/count.ts` | 文字数カウントと見出しセクションの範囲計算 |
| `src/timestamp.ts` | `@now` / `@td` / `@tm` の検出、日時の形式、候補の並び順 |
| `src/timestampSuggest.ts` | タイムスタンプの入力候補（Obsidian の `EditorSuggest`） |
| `src/toc.ts` | スクロール中だけ表示するフローティング目次 |
| `src/settings.ts` | 設定の型・既定値・設定タブ |
| `styles.css` | エディタ / プレビュー両方のスタイル |
| `main.js` | esbuild の出力。**リポジトリにコミットする**（Obsidian プラグインの配布物のため） |

## コマンド

```bash
npm run build   # tsc の型チェック + esbuild の production ビルド
npm test        # 回帰テスト
npm run dev     # watch ビルド
```

ビルドすると `main.js` が更新される。CSS のみの変更なら `main.js` は変わらない。

## 実装上の注意

- エディタの装飾は CodeMirror 6 の Decoration で行う。空白マークとルビ表示は同じ範囲に重ねると要素が分割されてルビが崩れるため、ルビ記法の範囲は空白マークから除外している（`src/main.ts` の `buildInvisibleDecorations`）
- 行末の改行マーク（`↵`）は widget として挿入するが、通常の文字として扱うと行が右端まで埋まったときにマークだけ折り返される。`styles.css` の `.jnt-line-break-mark` を幅ゼロの `inline-block` にしてぶら下げ表示にすることで回避している
- 長文ファイルの性能に配慮する。文字数カウントや見出しカウントは全文の再解析を避け、差分・キャッシュで処理している
- 見出し横の文字数の差分は、入力した文字ではなく編集した行全体を前後で数えて求める（`countLineDelta`）。差分で計算するのは、ふつうの本文と行内で閉じたルビ・傍点の行だけに限り、それ以外は `null` を返して全体を数え直す（入力が止まってから1回）。例外を個別に足して差分の対象を広げない。数え方の規則を変えたら、`countLineDelta` と `createContextualLineTest` も見直す
- 選択範囲のルビ・傍点除去では、両端の行の選択外の文字列も `removeSelectedNovelMarkup` に渡す。`linkTargets` はウィキリンクのリンク先と区切り、1行の Markdown 形式の内部リンクの `.md` パス（見出しを含む）と `#見出し` を出現順に返す。表示名は除去対象に残す。Markdown 形式の外部URL・画像・複数行リンク・参照形式と、表示名に `[ ]` を含むもの・タイトルの括弧が対にならないものは対象外。保護範囲は除去コマンド専用で、表示・文字数・目次には適用しない
- 同じノートの見出しリンク（`#見出し`）は、いったん保護したうえで、除去の前後で文字列が変わった見出しを指すものだけを `followRenamedHeadings` で書き換える。見出しとの照合は Obsidian の `stripHeading` に合わせる。選択範囲の外は書き換えない
- フローティング目次の見出しは `metadataCache` から取り、スクロールのたびに全文を解析しない。現在位置は、編集・閲覧の両モードで行番号を返す `currentMode.getScroll()` で判定する
- フローティング目次は、入力・ファイルを開く・モード切り替えに伴う自動スクロールでは出さない（`FloatingToc.suppress`）。表示位置は、非表示から表示に変わるときにだけ決める
- `src/count.ts` で frontmatter を除外するのは、ノートの先頭から始まるテキストを渡すとき（`startsAtTop`）だけ。セクション本文や途中からの選択範囲は、先頭が `---` でも frontmatter とみなさない。先頭からの選択範囲が frontmatter 全体を含むかは、選択文字列ではなくノート全文で判定する（`selectionCoversFrontmatter`）
- タイムスタンプの形式 ID は選択履歴として `data.json` に保存されるため、公開後は変更しない

## リリース手順

1. バージョンを以下のファイルで揃えて上げる
   - `manifest.json` の `version`
   - `package.json` の `version`
   - `package-lock.json` のトップレベルとルートパッケージの `version`
   - `versions.json` に `"<version>": "1.5.0"` を追記（値は `minAppVersion`）
2. **`README.md` の「変更履歴」に新バージョンの項目を追加する。**`[Unreleased]` があれば、その見出しを新バージョンと日付に置き換える。挙動が変わった場合は機能説明の記述も更新する
3. `npm test` と `npm run build`
4. `main` ブランチに直接コミットする（タグがリリース対象のコミットを指す必要があるため、ブランチは切らない）。1〜3 の変更は同じコミットにまとめる
5. タグを打って push する

   ```bash
   git tag <version> && git push origin main && git push origin <version>
   ```

6. リリースを作成する。添付は必ず `main.js` / `manifest.json` / `styles.css` の 3 ファイル

   ```bash
   gh release create <version> main.js manifest.json styles.css --title "<version>" --notes-file -
   ```

リリースノートは日本語で、「変更点」と「インストール」の見出し構成にする。インストールの案内は 3 ファイルを `.obsidian/plugins/japanese-novel-tool/` に配置する旨を書く。過去のリリースの本文を踏襲すること。

7. GitHub Actions の `Attest release assets` が成功したことを確認する。
   `.github/workflows/attest-release.yml` はリリース公開時に、タグのソースからテスト・ビルドし、添付された 3 ファイルとのバイト単位の一致を確認して GitHub artifact attestations を生成する。
   不一致（改行コードの違いを含む）やファイル不足の場合は証明を生成せず失敗する。公開物を自動で上書きしないので、原因を確認する。

既存リリースへ証明を追加する場合は、このワークフローをデフォルトブランチへ反映後、Actions の `Run workflow` で対象のタグを入力する。CLI では以下を実行できる。

```bash
gh workflow run attest-release.yml --ref main -f tag=0.1.10
```

ワークフローの成功後、ダウンロードした配布ファイルの証明は以下で確認できる。

```bash
gh attestation verify main.js --repo nonkuri/japanese-novel-tool
gh attestation verify manifest.json --repo nonkuri/japanese-novel-tool
gh attestation verify styles.css --repo nonkuri/japanese-novel-tool
```

証明の作成には GitHub Actions 上の実行が必要。ローカルでワークフローを追加しただけでは既存リリースのレビュー表示は変わらない。レビュー側でも再チェックが必要になる。
