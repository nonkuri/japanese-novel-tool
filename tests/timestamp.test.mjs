import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";

const { outputFiles } = await build({
  entryPoints: ["src/timestamp.ts"],
  bundle: true,
  format: "esm",
  write: false
});
const { findTimestampTrigger, orderTimestampFormats } =
  await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`);

const texts = (kind, date) => orderTimestampFormats(kind, []).map(({ format }) => format(date));

test("行頭・空白・日本語の直後で反応する", () => {
  assert.deepEqual(findTimestampTrigger("@now"), { kind: "now", from: 0 });
  assert.deepEqual(findTimestampTrigger("- @td"), { kind: "td", from: 2 });
  assert.deepEqual(findTimestampTrigger("本文@tm"), { kind: "tm", from: 2 });
});

test("入力途中・余分な文字・メールアドレスでは反応しない", () => {
  for (const text of ["@", "@no", "@nowa", "@td ", "user@now", "a.b@tm", "@@td", "now"]) {
    assert.equal(findTimestampTrigger(text), null, text);
  }
});

test("カーソルの後ろに半角英数字が続くときは反応しない", () => {
  assert.equal(findTimestampTrigger("@now", "here"), null);
  assert.equal(findTimestampTrigger("@td", "1"), null);
  assert.deepEqual(findTimestampTrigger("@now", "本文"), { kind: "now", from: 0 });
  assert.deepEqual(findTimestampTrigger("@now", " here"), { kind: "now", from: 0 });
});

test("日時・日付・時刻を各形式で出力する", () => {
  const date = new Date(2026, 11, 31, 14, 5, 9);
  assert.deepEqual(texts("now", date), [
    "2026-12-31 14:05",
    "2026-12-31 14:05:09",
    "2026/12/31 14:05",
    "2026年12月31日 14:05",
    "2026年12月31日 14時05分",
    "2026年12月31日（木） 14:05",
    "令和8年12月31日 14時05分",
    "二〇二六年十二月三十一日 十四時五分",
    "二〇二六年十二月三十一日 午後二時五分",
    "令和八年十二月三十一日 十四時五分",
    "2026-12-31 (Thu) 14:05",
    "2026-12-31 2:05 PM"
  ]);
  assert.deepEqual(texts("td", date), [
    "2026-12-31",
    "2026/12/31",
    "2026年12月31日",
    "2026年12月31日（木）",
    "12月31日",
    "令和8年12月31日",
    "二〇二六年十二月三十一日",
    "十二月三十一日",
    "令和八年十二月三十一日",
    "2026-12-31 (Thu)"
  ]);
  assert.deepEqual(texts("tm", date), [
    "14:05",
    "14:05:09",
    "14時05分",
    "午後2時05分",
    "十四時五分",
    "午後二時五分",
    "2:05 PM"
  ]);
});

test("一桁の月日と午前0時・正午を正しく出力する", () => {
  const midnight = new Date(2027, 0, 10, 0, 3, 0);
  assert.equal(texts("td", midnight)[0], "2027-01-10");
  assert.equal(texts("td", midnight)[6], "二〇二七年一月十日");
  assert.equal(texts("td", midnight)[9], "2027-01-10 (Sun)");
  assert.equal(texts("tm", midnight)[3], "午前0時03分");
  assert.equal(texts("tm", midnight)[4], "〇時三分");
  assert.equal(texts("tm", midnight)[5], "午前〇時三分");
  assert.equal(texts("tm", midnight)[6], "12:03 AM");
  const noon = new Date(2027, 0, 20, 12, 0, 0);
  assert.equal(texts("tm", noon)[3], "午後0時00分");
  assert.equal(texts("tm", noon)[4], "十二時〇分");
  assert.equal(texts("tm", noon)[5], "午後〇時〇分");
  assert.equal(texts("tm", noon)[6], "12:00 PM");
  assert.equal(texts("td", new Date(2027, 0, 20))[6], "二〇二七年一月二十日");
});

test("和暦の漢数字書式は改元日から元年と表記する", () => {
  const format = orderTimestampFormats("td", ["kanji-numeral-era"])[0].format;
  assert.equal(format(new Date(2019, 3, 30)), "平成三十一年四月三十日");
  assert.equal(format(new Date(2019, 4, 1)), "令和元年五月一日");
});

test("最近選んだ形式を先頭に並べ、未知のIDは無視する", () => {
  const ids = orderTimestampFormats("tm", ["am-pm", "removed", "kanji-numeral"]).map(({ id }) => id);
  assert.deepEqual(ids, [
    "am-pm",
    "kanji-numeral",
    "colon",
    "colon-seconds",
    "kanji",
    "kanji-numeral-am-pm",
    "english-am-pm"
  ]);
});
