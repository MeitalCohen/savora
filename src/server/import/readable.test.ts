import { describe, expect, it } from "vitest";

import { extractHtmlLang, extractReadableText } from "./readable";

const ARTICLE_PAGE = `<!doctype html>
<html lang="he-IL">
  <head>
    <title>כותרת מהטאג title</title>
    <meta property="og:title" content="עוגת תפוזים" />
    <script>window.tracking = { evil: true };</script>
    <style>.x { color: red }</style>
  </head>
  <body>
    <nav>ניווט ראשי</nav>
    <header>כותרת אתר</header>
    <article>
      <h1>עוגת תפוזים</h1>
      <p>עוגה בחושה וקלה להכנה.</p>
      <ul>
        <li>2 כוסות קמח</li>
        <li>1/2 כוס סוכר</li>
      </ul>
      <p>אופים 45 דקות.</p>
    </article>
    <footer>פוטר</footer>
  </body>
</html>`;

describe("extractReadableText", () => {
  it("prefers the article, drops chrome and scripts, and keeps the visible text", () => {
    const result = extractReadableText(ARTICLE_PAGE);

    expect(result.title).toBe("עוגת תפוזים");
    expect(result.text).toContain("עוגה בחושה וקלה להכנה.");
    expect(result.text).toContain("2 כוסות קמח");
    expect(result.text).toContain("אופים 45 דקות.");
    expect(result.text).not.toContain("ניווט ראשי");
    expect(result.text).not.toContain("פוטר");
    expect(result.text).not.toContain("window.tracking");
    expect(result.truncated).toBe(false);
  });

  it("truncates to the limit and says so", () => {
    const longPage = `<html><body><article>${"<p>מילה ".repeat(200)}</p></article></body></html>`;
    const result = extractReadableText(longPage, 100);

    expect(result.truncated).toBe(true);
    expect(result.text.length).toBe(100);
  });

  it("falls back to the body when there is no article or main", () => {
    const result = extractReadableText("<html><body><div><p>רק טקסט</p></div></body></html>");
    expect(result.text).toContain("רק טקסט");
  });

  it("returns an empty result for empty input", () => {
    expect(extractReadableText("")).toEqual({ title: null, text: "", truncated: false });
  });
});

describe("extractHtmlLang", () => {
  it("reads the lang attribute", () => {
    expect(extractHtmlLang('<html lang="en-GB">')).toBe("en-GB");
    expect(extractHtmlLang("<html lang='he'>")).toBe("he");
  });

  it("returns null when missing", () => {
    expect(extractHtmlLang("<html>")).toBeNull();
    expect(extractHtmlLang("")).toBeNull();
  });
});
