import { stripHeading, stripHeadingForLink } from "obsidian";
import { findHeadings, splitLines } from "./count";
import { linkTargets } from "./parser";

/**
 * 選択範囲のルビ・傍点を外して見出しの文字列が変わったとき、選択範囲にある同じノートの見出しへの
 * リンクを新しい見出しに合わせる。removed は source の from から to までを置き換える文字列。
 * 選択範囲の外は書き換えない。
 */
export function followRenamedHeadings(source: string, from: number, to: number, removed: string): string {
  const updated = source.slice(0, from) + removed + source.slice(to);
  // 除去では行数が変わらないので、見出しは行番号で対応付けられる
  const newTexts = new Map(findHeadings(splitLines(updated)).map((heading) => [heading.line, heading.text]));
  const headings = findHeadings(splitLines(source)).map(({ line, level, text }) => {
    const newText = newTexts.get(line) ?? text;
    return { level, key: headingKey(text), newText: newText === text ? null : newText };
  });
  if (headings.every((heading) => heading.newText === null)) return removed;

  const lineStart = from === 0 ? 0 : updated.lastIndexOf("\n", from - 1) + 1;
  const lineEnd = updated.indexOf("\n", from + removed.length);
  const lines = updated.slice(lineStart, lineEnd < 0 ? updated.length : lineEnd);
  let result = "";
  let start = 0;
  for (const { path, pathFrom, type } of linkTargets(lines, from - lineStart)) {
    const pathTo = pathFrom + path.length;
    if (!path.startsWith("#") || pathFrom < 0 || pathTo > removed.length) continue;

    // #親見出し#子見出し の形では、前から順に下位の見出しを探す
    const segments = path.slice(1).split("#");
    let index = -1;
    let level = 0;
    const followed = segments.map((segment) => {
      const key = headingKey(type === "wiki" ? segment : decodePath(segment));
      index = headings.findIndex((heading, i) => i > index && heading.level > level && heading.key === key);
      if (index < 0) {
        index = headings.length;
        return null;
      }
      level = headings[index].level;
      const newText = headings[index].newText;
      if (newText === null) return segment;
      const text = stripHeadingForLink(newText);
      return type === "markdown" ? text.replace(/ /g, "%20") : text;
    });
    if (followed.includes(null)) continue;
    result += removed.slice(start, pathFrom) + "#" + followed.join("#");
    start = pathTo;
  }
  return result + removed.slice(start);
}

function headingKey(text: string): string {
  return stripHeading(text).toLowerCase();
}

function decodePath(path: string): string {
  try {
    return decodeURI(path);
  } catch {
    return path;
  }
}
