export type NovelToken =
  | { type: "text"; text: string }
  | { type: "ruby"; base: string; ruby: string }
  | { type: "emphasis"; text: string };

// 半角パイプは表の区切りにも使われるため行内に限る。全角パイプは
// 複数行に付けた青空文庫形式の傍点を除去できるよう、改行を許す。
export const NOVEL_RUBY_REGEXP = /(?<base>[一-龠々仝〆〇ヶ]+|\|[^|｜《》\r\n\u2028\u2029]+|｜[^|｜《》]+)《(?<ruby>[^《》\r\n\u2028\u2029]+)》/gm;
// 傍点の中では、対になった単独の《…》は本文。改行や次の《《はまたがない。
export const KAKUYOMU_EMPHASIS_REGEXP = /《《(?<body>(?:[^《》\r\n\u2028\u2029]|《[^《》\r\n\u2028\u2029]*》)*)》》/gm;
// [[リンク先|表示名]] の区切りをルビの半角パイプと取り違えないよう、区切りまでを読み飛ばす。
const LINK_TARGET_PATTERN = "\\[\\[[^\\[\\]|\\r\\n]*\\|(?=[^\\[\\]\\r\\n]*\\]\\])";
const RUBY_SCAN_REGEXP = new RegExp(LINK_TARGET_PATTERN + "|" + NOVEL_RUBY_REGEXP.source, "gm");
const NOVEL_MARKUP_REGEXP = new RegExp(KAKUYOMU_EMPHASIS_REGEXP.source + "|" + RUBY_SCAN_REGEXP.source, "gm");

// from と to は保護する範囲。path は区切りや山括弧を除いたリンク先で、pathFrom から始まる。
type LinkTargets = Generator<{
  from: number;
  to: number;
  type: "wiki" | "markdown" | "bracketed";
  path: string;
  pathFrom: number;
}, void>;

type MarkupMatch = { from: number; to: number } & (
  | { type: "emphasis"; text: string }
  | { type: "ruby"; base: string; ruby: string; prefixLength: number }
);

// 両ビューで同じ順序で記法を消費し、傍点の内側にルビを重ねない。
export function* scanNovelMarkup(
  input: string,
  enableKakuyomuEmphasis: boolean,
  targets?: LinkTargets
): IterableIterator<MarkupMatch> {
  if (!input.includes("《")) return;

  const pattern = new RegExp(enableKakuyomuEmphasis ? NOVEL_MARKUP_REGEXP : RUBY_SCAN_REGEXP);
  let target = targets?.next().value;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(input)) !== null) {
    const { body, base, ruby } = match.groups!;
    if (body === undefined && base === undefined) continue; // リンク先と表示名の区切り
    const from = match.index;
    const to = pattern.lastIndex;
    // 選択範囲の除去時は、リンク先の途中で始まる記法を無視し、表示名から再開する。
    // リンク全体を親文字や傍点の本文として残せるときは外側の記法だけ除去できる。
    if (targets && target) {
      while (target && target.to <= from) target = targets.next().value;
      if (target && target.from <= from) {
        pattern.lastIndex = target.to;
        continue;
      }
      const bodyEnd = body !== undefined ? to - 2 : from + base.length;
      while (target && target.to <= bodyEnd) target = targets.next().value;
      if (target && target.from < to) continue;
    }
    if (body !== undefined) {
      yield { type: "emphasis", from, to, text: body };
    } else {
      const prefixLength = base.startsWith("|") || base.startsWith("｜") ? 1 : 0;
      yield { type: "ruby", from, to, base: base.slice(prefixLength), ruby, prefixLength };
    }
  }
}

export function parseNovelMarkup(input: string, enableKakuyomuEmphasis: boolean): NovelToken[] {
  const tokens: NovelToken[] = [];
  let plainStart = 0;
  for (const match of scanNovelMarkup(input, enableKakuyomuEmphasis)) {
    if (match.from > plainStart) {
      tokens.push({ type: "text", text: input.slice(plainStart, match.from) });
    }
    if (match.type === "emphasis") {
      tokens.push({ type: "emphasis", text: match.text });
    } else if (isEmphasisAnnotation(match.ruby)) {
      tokens.push({ type: "emphasis", text: match.base });
    } else {
      tokens.push({ type: "ruby", base: match.base, ruby: match.ruby });
    }
    plainStart = match.to;
  }
  if (plainStart < input.length) {
    tokens.push({ type: "text", text: input.slice(plainStart) });
  }
  return tokens;
}

export function stripNovelMarkup(input: string, enableKakuyomuEmphasis: boolean, targets?: LinkTargets): string {
  let result = "";
  let start = 0;
  for (const match of scanNovelMarkup(input, enableKakuyomuEmphasis, targets)) {
    result += input.slice(start, match.from) + (match.type === "ruby" ? match.base : match.text);
    start = match.to;
  }
  return result + input.slice(start);
}

/** 同じ行の Markdown リンクの閉じ括弧を探す。ファイル名中の括弧やエスケープは読み飛ばす。 */
function markdownDestinationEnd(source: string, start: number): number {
  let depth = 1;
  for (let i = start; i < source.length; i++) {
    const char = source[i];
    if (char === "\n" || char === "\r") break;
    if (char === "\\" && /[()\\]/.test(source[i + 1])) {
      i++;
    } else if (char === "(") {
      depth++;
    } else if (char === ")") {
      if (--depth === 0) return i;
    }
  }
  return -1;
}

/** リンク先だけを保護し、後ろのタイトルは表示名と同じように扱う。 */
function notePathLength(destination: string): number {
  const raw = destination.replace(/[ \t]+(?:"[^"]*"|'[^']*'|\([^()]*\))[ \t]*$/, "");
  const path = raw.trim().replace(/^<([^<>]+)>$/, "$1");
  // URL のスキーム・プロトコル相対 URL を除き、見出しやクエリより前の拡張子を見る。
  if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(path)) return 0;
  // # で始まるリンク先は、同じノートの見出しやブロックを指す。
  return /^(?:[^?#<>]+\.md(?:[?#][^<>]*)?|#[^<>]+)$/i.test(path) ? raw.length : 0;
}

/** ウィキリンクと Markdown 形式のノートリンクの保護範囲を、選択範囲の先頭を基準に出現順で返す。 */
export function* linkTargets(source: string, offset: number): LinkTargets {
  const wiki = /\[\[[^\[\]|\r\n]*(?:\|(?=[^\[\]\r\n]*\]\])|\]\])/;
  const markdown = /\[(?:\\[^\r\n]|[^\[\]\\\r\n])*\]\(/;
  const pattern = new RegExp(wiki.source + "|" + markdown.source, "g");
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    if (match[0].startsWith("[[")) {
      const from = match.index - offset;
      const path = match[0].slice(2).replace(/(?:\\?\||\]\])$/, "");
      yield { from, to: pattern.lastIndex - offset, type: "wiki", path, pathFrom: from + 2 };
      continue;
    }

    // 画像やエスケープされた [ は対象外。表示名は選択範囲のルビ除去に残す。
    const previous = source[match.index - 1];
    if (previous === "!" || previous === "\\") continue;
    const start = pattern.lastIndex;
    const end = markdownDestinationEnd(source, start);
    if (end < 0) continue;
    const length = notePathLength(source.slice(start, end));
    if (!length) continue;
    const from = start - offset;
    const [, prefix, path] = /^([ \t]*<?)(.*?)>?[ \t]*$/.exec(source.slice(start, start + length))!;
    yield {
      from,
      to: from + length,
      type: prefix.endsWith("<") ? "bracketed" : "markdown",
      path,
      pathFrom: from + prefix.length
    };
    pattern.lastIndex = end + 1;
  }
}

export function removeNovelMarkup(input: string, enableKakuyomuEmphasis: boolean): string {
  return removeSelectedNovelMarkup("", input, "", enableKakuyomuEmphasis);
}

/** リンクの途中だけが選択された場合も、両端の行を補ってリンク先を判定する。 */
export function removeSelectedNovelMarkup(
  before: string,
  selection: string,
  after: string,
  enableKakuyomuEmphasis: boolean
): string {
  if (!selection.includes("《")) return selection;
  const source = before + selection + after;
  const targets = (source.includes("[[") || source.includes("](")) ? linkTargets(source, before.length) : undefined;
  return stripNovelMarkup(selection, enableKakuyomuEmphasis, targets);
}

function isEmphasisAnnotation(annotation: string): boolean {
  const chars = Array.from(annotation);
  if (chars.length === 0) {
    return false;
  }
  if (chars.every((char) => char === "・" || char === "﹅" || char === "﹆")) {
    return true;
  }
  return chars.every((char) => char === chars[0]) && !/[\p{Letter}\p{Number}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(chars[0]);
}
