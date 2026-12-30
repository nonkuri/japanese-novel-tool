import { stripNovelMarkup } from "./parser";

export interface CountOptions {
  excludeWhitespace: boolean;
  excludeNewlines: boolean;
  excludeRuby: boolean;
  excludeCallouts: boolean;
  excludeComments: boolean;
  excludeFrontmatter: boolean;
  excludeHeadings: boolean;
  excludeMarkdownControls: boolean;
  enableKakuyomuEmphasis: boolean;
}

export interface HeadingSection {
  line: number;
  level: number;
  text: string;
  count: number;
}

export interface HeadingRef {
  line: number;
  level: number;
  text: string;
}

interface Heading {
  line: number;
  level: number;
  text: string;
}

const COMMENT_PATTERN = /%%[\s\S]*?%%/g;
const NEWLINE_PATTERN = /\r\n|\r|\n/g;
const WHITESPACE_EXCEPT_NEWLINES_PATTERN = /[^\S\r\n]+/g;
const ATX_HEADING_PATTERN = /^(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/;
const SETEXT_HEADING_PATTERN = /^[ \t]*(=+|-+)[ \t]*$/;
const FRONTMATTER_END_PATTERN = /^---[ \t]*$/;
const FENCE_PATTERN = /^[ \t]{0,3}(`{3,}|~{3,})/;
const CALLOUT_START_PATTERN = /^[ \t]*>[ \t]*\[![^\]]+\]/i;
const BLOCKQUOTE_PATTERN = /^[ \t]*>/;

/**
 * startsAtTop は、ノートの先頭から始まるテキストを渡すときだけ true にする。
 * セクション本文や途中からの選択範囲は、先頭が区切り線の --- でも frontmatter ではない。
 */
export function countNovelCharacters(markdown: string, options: CountOptions, startsAtTop = false): number {
  return prepareTextForCount(markdown, options, startsAtTop).length;
}

export function prepareTextForCount(source: string, options: CountOptions, startsAtTop = false): string {
  if (startsAtTop && (options.excludeFrontmatter || options.excludeHeadings)) {
    const lines = splitLines(source);
    const bodyStart = getFrontmatterLineCount(lines);
    if (bodyStart > 0) {
      const body = prepareTextForCount(lines.slice(bodyStart).join("\n"), options);
      if (options.excludeFrontmatter) {
        return body;
      }
      // frontmatter に見出しはないので、見出しの除外は本文だけに適用する
      const frontmatter = lines.slice(0, bodyStart).join("\n") + (bodyStart < lines.length ? "\n" : "");
      return prepareTextForCount(frontmatter, { ...options, excludeHeadings: false }) + body;
    }
  }

  let text = source;
  if (options.excludeComments) {
    text = text.replace(COMMENT_PATTERN, "");
  }
  if (options.excludeCallouts) {
    text = removeCallouts(text);
  }
  if (options.excludeHeadings) {
    text = removeHeadingLines(text);
  }
  if (options.excludeRuby) {
    text = stripNovelMarkup(text, options.enableKakuyomuEmphasis);
  }
  if (options.excludeMarkdownControls) {
    text = stripMarkdownControls(text);
  }
  if (options.excludeWhitespace) {
    text = text.replace(WHITESPACE_EXCEPT_NEWLINES_PATTERN, "");
  }
  if (options.excludeNewlines) {
    text = text.replace(NEWLINE_PATTERN, "");
  }
  return text;
}

/**
 * 1行の編集による文字数の増減を返す。ルビ・リンク・行内コメントの中の編集も正しく数えるため、
 * 変更した文字ではなく行全体を数え直して差を取る。前後の行を見ないと決まらないときは null。
 */
export function countLineDelta(oldLine: string, newLine: string, options: CountOptions): number | null {
  const lines = [oldLine, newLine];
  // 空行に文字が入ると、次の行が --- なら見出しになり、直前が Callout なら除外の範囲も変わる
  if (lines.some((line) => line.trim() === "")) {
    return null;
  }
  // 引用でなくなった行は、次の行が --- だと見出しになる
  if (BLOCKQUOTE_PATTERN.test(oldLine) !== BLOCKQUOTE_PATTERN.test(newLine)) {
    return null;
  }
  // %% の数が変わると、別の行の %% との対応も変わる
  if (options.excludeComments && countCommentMarkers(oldLine) !== countCommentMarkers(newLine)) {
    return null;
  }
  // 記号だけの箇条書きは、除外するときに次の行の先頭の空白まで含めて取り除かれる
  if (options.excludeMarkdownControls && lines.some((line) => /^\s*(?:[-*+]|\d+\.)\s*$/.test(line))) {
    return null;
  }
  // コードブロックの囲みが変わると、後続の見出しの判定も変わる
  if (lines.some((line) => FENCE_PATTERN.test(line) || line.includes("```"))) {
    return null;
  }

  const counts: number[] = [];
  for (const line of lines) {
    const text = prepareTextForCount(`\n${line}\n`, options);
    // 記号が残っていれば、複数行にまたがる記法の一部かもしれない
    if ((options.excludeRuby && /[《》]/.test(text)) || (options.excludeMarkdownControls && /[[\]`]/.test(text))) {
      return null;
    }
    counts.push(text.length);
  }
  return counts[1] - counts[0];
}

function countCommentMarkers(line: string): number {
  return line.split("%%").length - 1;
}

/**
 * 複数行コメントが含まれうる行の範囲（両端を含む）を返す。%% が奇数個の行で開閉するとみなす。
 * セクションごとに数えると対応が変わりうるため、個々のコメントではなく全体を広めに取る。
 */
export function findMultilineCommentRange(source: string): { from: number; to: number } | null {
  if (!source.includes("%%")) {
    return null;
  }
  let from = -1;
  let to = -1;
  splitLines(source).forEach((line, index) => {
    const markers = countCommentMarkers(line);
    if (markers === 0) return;
    if (from < 0 && markers % 2 === 1) from = index;
    to = index;
  });
  return from < 0 ? null : { from, to };
}

export function getHeadingSections(source: string, options: CountOptions): HeadingSection[] {
  const lines = splitLines(source);
  const headings = findHeadings(lines);
  const endLines = getSectionEndLines(headings, lines.length);
  return headings.map((heading, index) => {
    const sectionText = lines.slice(heading.line + 1, endLines[index]).join("\n");
    return {
      ...heading,
      count: countNovelCharacters(sectionText, options)
    };
  });
}

function getSectionEndLines(headings: Heading[], totalLines: number): number[] {
  const endLines = headings.map(() => totalLines);
  const stack: Array<{ index: number; level: number }> = [];
  headings.forEach((heading, index) => {
    while (stack.length > 0 && stack[stack.length - 1].level >= heading.level) {
      const open = stack.pop();
      if (open) {
        endLines[open.index] = heading.line;
      }
    }
    stack.push({ index, level: heading.level });
  });
  return endLines;
}

export function getHeadingSectionAtOffset(source: string, offset: number, options: CountOptions): HeadingSection | undefined {
  const sections = getHeadingSectionsAtOffset(source, offset, options);
  return sections[sections.length - 1];
}

export function getHeadingSectionsAtOffset(source: string, offset: number, options: CountOptions): HeadingSection[] {
  const lines = splitLines(source);
  const lineStarts = getLineStarts(source, lines);
  const targetLine = findLineAtOffset(lineStarts, offset);
  const headings = findHeadings(lines);

  const ancestors: Array<{ heading: Heading; index: number }> = [];
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index];
    if (heading.line > targetLine) {
      break;
    }

    while (ancestors.length > 0 && ancestors[ancestors.length - 1].heading.level >= heading.level) {
      ancestors.pop();
    }
    ancestors.push({ heading, index });
  }

  if (ancestors.length === 0) {
    return [];
  }

  return ancestors.map(({ heading, index }) => {
    const nextHeading = headings.slice(index + 1).find((candidate) => candidate.level <= heading.level);
    const endLine = nextHeading?.line ?? lines.length;
    const sectionText = lines.slice(heading.line + 1, endLine).join("\n");
    return {
      ...heading,
      count: countNovelCharacters(sectionText, options)
    };
  });
}

export type HeadingSectionRangeKind = "section" | "preamble" | "document";

export interface HeadingSectionRange {
  /** 見出し行 (0 始まり)。section 以外では 0。 */
  headingLine: number;
  /** 本文の開始行 (見出しを除いたコピー範囲の先頭、0 始まり) */
  bodyStartLine: number;
  /** セクション末尾の次の行 (排他的) */
  endLine: number;
  /**
   * 対象範囲の種類。
   * - "section":  カーソルが属する見出しセクション
   * - "preamble": 見出しはあるがカーソルが最初の見出しより前(前文)
   * - "document": 見出しが1つもないファイル(全文)
   */
  kind: HeadingSectionRangeKind;
}

/**
 * カーソル位置(offset)が属するコピー対象範囲の行範囲を返す。
 * 見出しが1つもないファイルは全文(document)、最初の見出しより前の前文は
 * 先頭から最初の見出し直前まで(preamble)、それ以外は最も内側の見出し
 * セクション(section)を返す。
 */
export function getHeadingSectionRangeAtOffset(source: string, offset: number): HeadingSectionRange {
  const lines = splitLines(source);
  const lineStarts = getLineStarts(source, lines);
  const targetLine = findLineAtOffset(lineStarts, offset);
  const headings = findHeadings(lines);

  if (headings.length === 0) {
    return { headingLine: 0, bodyStartLine: 0, endLine: lines.length, kind: "document" };
  }

  const ancestors: Array<{ heading: Heading; index: number }> = [];
  for (let index = 0; index < headings.length; index += 1) {
    const heading = headings[index];
    if (heading.line > targetLine) {
      break;
    }
    while (ancestors.length > 0 && ancestors[ancestors.length - 1].heading.level >= heading.level) {
      ancestors.pop();
    }
    ancestors.push({ heading, index });
  }

  const current = ancestors[ancestors.length - 1];
  if (!current) {
    // カーソルが最初の見出しより前にある: 先頭から最初の見出し直前までが前文
    return { headingLine: 0, bodyStartLine: 0, endLine: headings[0].line, kind: "preamble" };
  }

  const nextHeading = headings.slice(current.index + 1).find((candidate) => candidate.level <= current.heading.level);
  const endLine = nextHeading?.line ?? lines.length;
  // setext 見出し(下線形式)は見出しが 2 行を占めるため本文開始を 1 行ずらす
  const isAtx = ATX_HEADING_PATTERN.test(lines[current.heading.line] ?? "");
  const bodyStartLine = current.heading.line + (isAtx ? 1 : 2);
  return { headingLine: current.heading.line, bodyStartLine, endLine, kind: "section" };
}

export function getHeadingAncestorsAtOffset(source: string, offset: number): HeadingRef[] {
  const lines = splitLines(source);
  const lineStarts = getLineStarts(source, lines);
  const targetLine = findLineAtOffset(lineStarts, offset);
  return getHeadingAncestorsFromHeadings(findHeadings(lines), targetLine);
}

export function getHeadingAncestorsFromHeadings(headings: readonly HeadingRef[], targetLine: number): HeadingRef[] {
  const ancestors: HeadingRef[] = [];

  for (const heading of headings) {
    if (heading.line > targetLine) {
      break;
    }

    while (ancestors.length > 0 && ancestors[ancestors.length - 1].level >= heading.level) {
      ancestors.pop();
    }
    ancestors.push(heading);
  }

  return ancestors;
}

export function isHeadingLineAtOffset(source: string, offset: number): boolean {
  const lines = splitLines(source);
  const lineStarts = getLineStarts(source, lines);
  const targetLine = findLineAtOffset(lineStarts, offset);
  return findHeadings(lines).some((heading) => heading.line === targetLine);
}

export function formatCount(count: number): string {
  return count.toLocaleString("en-US");
}

export function stripMarkdownControls(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, (match) => match.replace(/```[^\n]*\n?|```/g, ""))
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/!\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g, "")
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/^(\s{0,3})#{1,6}\s+/gm, "$1")
    .replace(/^(\s{0,3})([-*+]|\d+\.)\s+/gm, "$1")
    .replace(/^(\s{0,3})>\s?/gm, "$1")
    .replace(/[*_~=#|\\>-]/g, "");
}

function removeCallouts(source: string): string {
  const lines = splitLines(source);
  const result: string[] = [];
  let inCallout = false;
  for (const line of lines) {
    if (!inCallout && CALLOUT_START_PATTERN.test(line)) {
      inCallout = true;
      continue;
    }
    if (inCallout) {
      if (BLOCKQUOTE_PATTERN.test(line) || line.trim() === "") {
        continue;
      }
      inCallout = false;
    }
    result.push(line);
  }
  return result.join("\n");
}

function removeHeadingLines(source: string): string {
  const lines = splitLines(source);
  const headings = new Set(findHeadings(lines, 0).map((heading) => heading.line));
  return lines.filter((_, index) => !headings.has(index)).join("\n");
}

/** ノート先頭の frontmatter の行数（前後の --- を含む）。ない場合や閉じていない場合は 0。 */
function getFrontmatterLineCount(lines: string[]): number {
  // Obsidian は、開始行の --- の後ろに空白があると frontmatter とみなさない
  if (lines[0] !== "---") {
    return 0;
  }
  const end = lines.findIndex((line, index) => index > 0 && FRONTMATTER_END_PATTERN.test(line));
  return end + 1;
}

/**
 * ノートの先頭からの選択範囲が、frontmatter 全体を含むかどうか。
 * 選択範囲だけで判定すると、「----」の途中までの選択などを閉じの --- と誤認する。
 */
export function selectionCoversFrontmatter(source: string, selectionLength: number): boolean {
  const lines = splitLines(source);
  const lineCount = getFrontmatterLineCount(lines);
  return lineCount > 0 && selectionLength >= lines.slice(0, lineCount).join("\n").length;
}

/** ノート全文以外を渡すときは、startLine に 0 を指定して frontmatter の判定を省く。 */
function findHeadings(lines: string[], startLine = getFrontmatterLineCount(lines)): Heading[] {
  const headings: Heading[] = [];
  let fenceMarker: string | null = null;

  for (let line = startLine; line < lines.length; line += 1) {
    const value = lines[line] ?? "";
    const fenceMatch = value.match(FENCE_PATTERN);
    if (fenceMatch) {
      const marker = fenceMatch[1] ?? "";
      if (fenceMarker === null) {
        fenceMarker = marker;
      } else if (marker[0] === fenceMarker[0] && marker.length >= fenceMarker.length) {
        fenceMarker = null;
      }
      continue;
    }

    if (fenceMarker !== null || BLOCKQUOTE_PATTERN.test(value)) {
      continue;
    }

    const atxMatch = value.match(ATX_HEADING_PATTERN);
    if (atxMatch) {
      headings.push({
        line,
        level: atxMatch[1]?.length ?? 1,
        text: atxMatch[2]?.trim() ?? ""
      });
      continue;
    }

    const nextLine = lines[line + 1] ?? "";
    const setextMatch = nextLine.match(SETEXT_HEADING_PATTERN);
    if (value.trim() !== "" && setextMatch) {
      headings.push({
        line,
        level: setextMatch[1]?.startsWith("=") ? 1 : 2,
        text: value.trim()
      });
      line += 1;
    }
  }

  return headings;
}

function splitLines(source: string): string[] {
  return source.split(/\r\n|\r|\n/);
}

function getLineStarts(source: string, lines: string[]): number[] {
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  if (source.endsWith("\n")) {
    starts.push(source.length);
  }
  return starts;
}

function findLineAtOffset(lineStarts: number[], offset: number): number {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const start = lineStarts[mid] ?? 0;
    const next = lineStarts[mid + 1] ?? Number.POSITIVE_INFINITY;
    if (offset < start) {
      high = mid - 1;
    } else if (offset >= next) {
      low = mid + 1;
    } else {
      return mid;
    }
  }
  return Math.max(0, lineStarts.length - 1);
}
