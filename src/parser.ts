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

type MarkupMatch = { from: number; to: number } & (
  | { type: "emphasis"; text: string }
  | { type: "ruby"; base: string; ruby: string; prefixLength: number }
);

// 両ビューで同じ順序で記法を消費し、傍点の内側にルビを重ねない。
export function* scanNovelMarkup(input: string, enableKakuyomuEmphasis: boolean): IterableIterator<MarkupMatch> {
  if (!input.includes("《")) return;

  const pattern = new RegExp(enableKakuyomuEmphasis ? NOVEL_MARKUP_REGEXP : RUBY_SCAN_REGEXP);
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(input)) !== null) {
    const { body, base, ruby } = match.groups!;
    const from = match.index;
    const to = pattern.lastIndex;
    if (body !== undefined) {
      yield { type: "emphasis", from, to, text: body };
    } else if (base !== undefined) {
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

export function stripNovelMarkup(input: string, enableKakuyomuEmphasis: boolean): string {
  return parseNovelMarkup(input, enableKakuyomuEmphasis)
    .map((token) => {
      if (token.type === "ruby") return token.base;
      if (token.type === "emphasis") return token.text;
      return token.text;
    })
    .join("");
}

export function removeNovelMarkup(input: string, enableKakuyomuEmphasis: boolean): string {
  return stripNovelMarkup(input, enableKakuyomuEmphasis);
}

/**
 * 選択範囲のルビと傍点を除去する。リンクの途中から、または途中まで選択していても、
 * [[リンク先|表示名]] のリンク先と区切りは変えない。before と after は同じ行の選択範囲の前後。
 */
export function removeSelectedNovelMarkup(
  before: string,
  selection: string,
  after: string,
  enableKakuyomuEmphasis: boolean
): string {
  const remove = (text: string): string => removeNovelMarkup(text, enableKakuyomuEmphasis);

  // 選択範囲より前で [[ が開いている
  let head = "";
  if (/\[\[[^\[\]|\r\n]*$/.test(before)) {
    head = /^[^\[\]|\r\n]*\|(?=[^\[\]\r\n]*\]\])/.exec(selection + after)?.[0] ?? "";
    if (head.length >= selection.length) return selection;
  }
  const rest = selection.slice(head.length);

  // 選択範囲の最後のリンクが、選択範囲より後ろで閉じている
  const tail = /\[\[[^\[\]|\r\n]*(\|[^\[\]\r\n]*)?$/.exec(rest);
  if (tail && /^[^\[\]\r\n]*\]\]/.test(after)) {
    const aliasStart = tail[1] === undefined ? rest.length : rest.length - tail[1].length + 1;
    if (tail[1] !== undefined || /^[^\]]*\|/.test(after)) {
      return head + remove(rest.slice(0, tail.index)) + rest.slice(tail.index, aliasStart) + remove(rest.slice(aliasStart));
    }
  }
  return head + remove(rest);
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
