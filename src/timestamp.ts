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
const ENGLISH_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const KANJI_DIGITS = ["〇", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
const KANJI_UNITS = [[10_000, "万"], [1_000, "千"], [100, "百"], [10, "十"]] as const;
// 日本語は単語を空白で区切らないため、本文の直後でも反応させる。
// メールアドレスなどの途中だけを除外する。
const TRIGGER_PATTERN = /(?:^|[^A-Za-z0-9._%+@-])@(now|td|tm)$/;

const pad = (value: number): string => String(value).padStart(2, "0");

const hyphenDate = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const slashDate = (d: Date): string => `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
const monthDay = (d: Date): string => `${d.getMonth() + 1}月${d.getDate()}日`;
const kanjiUnitDate = (d: Date): string => `${d.getFullYear()}年${monthDay(d)}`;
const weekdayDate = (d: Date): string => `${kanjiUnitDate(d)}（${WEEKDAYS[d.getDay()]}）`;
const englishWeekdayDate = (d: Date): string => `${hyphenDate(d)} (${ENGLISH_WEEKDAYS[d.getDay()]})`;
function getJapaneseEra(d: Date): { era: string; year: string } {
  const parts = new Intl.DateTimeFormat("ja-JP-u-ca-japanese", { era: "long", year: "numeric" }).formatToParts(d);
  const era = parts.find((part) => part.type === "era")?.value ?? "";
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  return { era, year: year === "1" ? "元" : year };
}

const eraDate = (d: Date): string => {
  const { era, year } = getJapaneseEra(d);
  return `${era}${year}年${monthDay(d)}`;
};

/** 日時の数値を「二十三」のように位の単位を使った漢数字にする。 */
function toKanjiNumber(value: number): string {
  for (const [base, unit] of KANJI_UNITS) {
    if (value < base) continue;
    const leading = Math.floor(value / base);
    const remainder = value % base;
    const prefix = leading === 1 && base < 10_000 ? "" : toKanjiNumber(leading);
    return prefix + unit + (remainder === 0 ? "" : toKanjiNumber(remainder));
  }
  return KANJI_DIGITS[value];
}

const kanjiNumeralMonthDay = (d: Date): string =>
  `${toKanjiNumber(d.getMonth() + 1)}月${toKanjiNumber(d.getDate())}日`;

const kanjiNumeralDate = (d: Date): string => {
  const year = Array.from(String(d.getFullYear()), (digit) => KANJI_DIGITS[Number(digit)]).join("");
  return `${year}年${kanjiNumeralMonthDay(d)}`;
};

const kanjiNumeralEraDate = (d: Date): string => {
  const { era, year } = getJapaneseEra(d);
  const kanjiYear = year.replace(/\d+/g, (digits) => toKanjiNumber(Number(digits)));
  return `${era}${kanjiYear}年${kanjiNumeralMonthDay(d)}`;
};

const colonTime = (d: Date): string => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const colonTimeSeconds = (d: Date): string => `${colonTime(d)}:${pad(d.getSeconds())}`;
const kanjiUnitTime = (d: Date): string => `${d.getHours()}時${pad(d.getMinutes())}分`;
const kanjiNumeralTime = (d: Date): string =>
  `${toKanjiNumber(d.getHours())}時${toKanjiNumber(d.getMinutes())}分`;
const amPm = (hour: number): string => hour < 12 ? "午前" : "午後";
const amPmTime = (d: Date): string =>
  `${amPm(d.getHours())}${d.getHours() % 12}時${pad(d.getMinutes())}分`;
const kanjiNumeralAmPmTime = (d: Date): string =>
  `${amPm(d.getHours())}${toKanjiNumber(d.getHours() % 12)}時${toKanjiNumber(d.getMinutes())}分`;
const englishAmPmTime = (d: Date): string => {
  const hour = d.getHours();
  return `${hour % 12 || 12}:${pad(d.getMinutes())} ${hour < 12 ? "AM" : "PM"}`;
};

export const TIMESTAMP_FORMATS: Record<TimestampKind, readonly TimestampFormat[]> = {
  now: [
    { id: "hyphen", format: (d) => `${hyphenDate(d)} ${colonTime(d)}` },
    { id: "hyphen-seconds", format: (d) => `${hyphenDate(d)} ${colonTimeSeconds(d)}` },
    { id: "slash", format: (d) => `${slashDate(d)} ${colonTime(d)}` },
    { id: "kanji-colon", format: (d) => `${kanjiUnitDate(d)} ${colonTime(d)}` },
    { id: "kanji", format: (d) => `${kanjiUnitDate(d)} ${kanjiUnitTime(d)}` },
    { id: "weekday", format: (d) => `${weekdayDate(d)} ${colonTime(d)}` },
    { id: "era", format: (d) => `${eraDate(d)} ${kanjiUnitTime(d)}` },
    { id: "kanji-numeral", format: (d) => `${kanjiNumeralDate(d)} ${kanjiNumeralTime(d)}` },
    { id: "kanji-numeral-am-pm", format: (d) => `${kanjiNumeralDate(d)} ${kanjiNumeralAmPmTime(d)}` },
    { id: "kanji-numeral-era", format: (d) => `${kanjiNumeralEraDate(d)} ${kanjiNumeralTime(d)}` },
    { id: "english-weekday", format: (d) => `${englishWeekdayDate(d)} ${colonTime(d)}` },
    { id: "english-am-pm", format: (d) => `${hyphenDate(d)} ${englishAmPmTime(d)}` }
  ],
  td: [
    { id: "hyphen", format: hyphenDate },
    { id: "slash", format: slashDate },
    { id: "kanji", format: kanjiUnitDate },
    { id: "weekday", format: weekdayDate },
    { id: "month-day", format: monthDay },
    { id: "era", format: eraDate },
    { id: "kanji-numeral", format: kanjiNumeralDate },
    { id: "kanji-numeral-month-day", format: kanjiNumeralMonthDay },
    { id: "kanji-numeral-era", format: kanjiNumeralEraDate },
    { id: "english-weekday", format: englishWeekdayDate }
  ],
  tm: [
    { id: "colon", format: colonTime },
    { id: "colon-seconds", format: colonTimeSeconds },
    { id: "kanji", format: kanjiUnitTime },
    { id: "am-pm", format: amPmTime },
    { id: "kanji-numeral", format: kanjiNumeralTime },
    { id: "kanji-numeral-am-pm", format: kanjiNumeralAmPmTime },
    { id: "english-am-pm", format: englishAmPmTime }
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
