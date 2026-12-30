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

type LinkTargets = Generator<{ from: number; to: number }, void>;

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

/** リンク先と区切りの位置を、選択範囲の先頭を基準に返す。 */
function* linkTargets(source: string, offset: number): LinkTargets {
  const pattern = /\[\[[^\[\]|\r\n]*(?:\|(?=[^\[\]\r\n]*\]\])|\]\])/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(source)) !== null) {
    yield { from: match.index - offset, to: pattern.lastIndex - offset };
  }
}

export function removeNovelMarkup(input: string, enableKakuyomuEmphasis: boolean): string {
  return removeSelectedNovelMarkup("", input, "", enableKakuyomuEmphasis);
}

/** 選択の端が [[ や ]] の間でもリンク先を判定できるよう、両端の行を補ってから解析する。 */
export function removeSelectedNovelMarkup(
  before: string,
  selection: string,
  after: string,
  enableKakuyomuEmphasis: boolean
): string {
  if (!selection.includes("《")) return selection;
  const source = before + selection + after;
  const targets = source.includes("[[") ? linkTargets(source, before.length) : undefined;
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
