export type TimestampKind = "now" | "td" | "tm";

export interface TimestampFormat {
  /** 選択履歴として設定に保存するため、公開後は変更しない。 */
  id: string;
  format: (date: Date) => string;
}

export interface TimestampTrigger {
  kind: TimestampKind;
  /** 行内での @ の位置 */
  from: number;
}

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];
const KANJI_DIGITS = ["〇", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
// 日本語は単語を空白で区切らないため、本文の直後でも反応させる。
// メールアドレスなどの途中だけを除外する。
const TRIGGER_PATTERN = /(?:^|[^A-Za-z0-9._%+@-])@(now|td|tm)$/;

const pad = (value: number): string => String(value).padStart(2, "0");

const hyphenDate = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const slashDate = (d: Date): string => `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
const monthDay = (d: Date): string => `${d.getMonth() + 1}月${d.getDate()}日`;
const kanjiUnitDate = (d: Date): string => `${d.getFullYear()}年${monthDay(d)}`;
const weekdayDate = (d: Date): string => `${kanjiUnitDate(d)}（${WEEKDAYS[d.getDay()]}）`;
const eraDate = (d: Date): string => {
  const parts = new Intl.DateTimeFormat("ja-JP-u-ca-japanese", { era: "long", year: "numeric" }).formatToParts(d);
  const era = parts.find((part) => part.type === "era")?.value ?? "";
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  return `${era}${year === "1" ? "元" : year}年${monthDay(d)}`;
};

/** 1〜99 を「二十三」のような漢数字にする。 */
function toKanjiNumber(value: number): string {
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  return (tens > 1 ? KANJI_DIGITS[tens] : "") + (tens > 0 ? "十" : "") + (ones > 0 ? KANJI_DIGITS[ones] : "");
}

const kanjiNumeralDate = (d: Date): string => {
  const year = Array.from(String(d.getFullYear()), (digit) => KANJI_DIGITS[Number(digit)]).join("");
  return `${year}年${toKanjiNumber(d.getMonth() + 1)}月${toKanjiNumber(d.getDate())}日`;
};

const colonTime = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const colonTimeSeconds = (d: Date): string => `${colonTime(d)}:${pad(d.getSeconds())}`;
const kanjiUnitTime = (d: Date): string => `${d.getHours()}時${pad(d.getMinutes())}分`;
const amPmTime = (d: Date): string =>
  `${d.getHours() < 12 ? "午前" : "午後"}${d.getHours() % 12}時${pad(d.getMinutes())}分`;

export const TIMESTAMP_FORMATS: Record<TimestampKind, readonly TimestampFormat[]> = {
  now: [
    { id: "hyphen", format: (d) => `${hyphenDate(d)} ${colonTime(d)}` },
    { id: "hyphen-seconds", format: (d) => `${hyphenDate(d)} ${colonTimeSeconds(d)}` },
    { id: "slash", format: (d) => `${slashDate(d)} ${colonTime(d)}` },
    { id: "kanji-colon", format: (d) => `${kanjiUnitDate(d)} ${colonTime(d)}` },
    { id: "kanji", format: (d) => `${kanjiUnitDate(d)} ${kanjiUnitTime(d)}` },
    { id: "weekday", format: (d) => `${weekdayDate(d)} ${colonTime(d)}` },
    { id: "era", format: (d) => `${eraDate(d)} ${kanjiUnitTime(d)}` }
  ],
  td: [
    { id: "hyphen", format: hyphenDate },
    { id: "slash", format: slashDate },
    { id: "kanji", format: kanjiUnitDate },
    { id: "weekday", format: weekdayDate },
    { id: "month-day", format: monthDay },
    { id: "era", format: eraDate },
    { id: "kanji-numeral", format: kanjiNumeralDate }
  ],
  tm: [
    { id: "colon", format: colonTime },
    { id: "colon-seconds", format: colonTimeSeconds },
    { id: "kanji", format: kanjiUnitTime },
    { id: "am-pm", format: amPmTime }
  ]
};

/**
 * カーソルより前の文字列が @now / @td / @tm で終わっていれば、その種類と位置を返す。
 * @nowhere のように、カーソルの後ろへ単語が続くときは反応しない。
 */
export function findTimestampTrigger(textBeforeCursor: string, textAfterCursor = ""): TimestampTrigger | null {
  const match = TRIGGER_PATTERN.exec(textBeforeCursor);
  if (!match || /^[A-Za-z0-9_]/.test(textAfterCursor)) return null;
  const kind = match[1] as TimestampKind;
  return { kind, from: textBeforeCursor.length - kind.length - 1 };
}

/** 最近選んだ順に並べ、まだ選んでいない形式は既定の順で後ろに続ける。 */
export function orderTimestampFormats(kind: TimestampKind, recentIds: readonly string[]): TimestampFormat[] {
  const formats = TIMESTAMP_FORMATS[kind];
  const recent = recentIds
    .map((id) => formats.find((format) => format.id === id))
    .filter((format): format is TimestampFormat => format !== undefined);
  return [...recent, ...formats.filter((format) => !recent.includes(format))];
}
