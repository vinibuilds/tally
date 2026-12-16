import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Notes } from "../src/components/Notes";
import { stepCount, toggleStep } from "../src/lib/steps";
import { dictionaries } from "../src/lib/strings";
import { StringsContext } from "../src/strings-context";

const html = (notes: string) =>
  renderToStaticMarkup(
    createElement(
      StringsContext.Provider,
      { value: dictionaries.en },
      createElement(Notes, { notes, onToggleStep: () => {} }),
    ),
  );

// Intent (task page spec): notes are Markdown, but raw HTML stays text and nothing leaves the device.
describe("rendered notes", () => {
  it("shows Markdown as headings, bold, lists, quotes and links in a new tab", () => {
    const out = html(
      "# Plan\n\n**Bring** the *keys*\n\n- one\n- two\n\n> quoted\n\n[docs](https://example.com/a)",
    );
    expect(out).toContain("<h1>Plan</h1>");
    expect(out).toContain("<strong>Bring</strong>");
    expect(out).toContain("<li>one</li>");
    expect(out).toContain("<blockquote>");
    expect(out).toContain('href="https://example.com/a" target="_blank" rel="noopener noreferrer"');
  });

  it("keeps a script tag and an onerror image as text, never as elements", () => {
    const out = html('<script>alert(1)</script>\n\nhello <img src=x onerror="alert(2)"> there');
    expect(out).not.toMatch(/<script/i);
    expect(out).not.toMatch(/<img/i);
    expect(out).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(out).toContain("&lt;img src=x onerror=&quot;alert(2)&quot;&gt;");
  });

  it("shows a web image as a link and never as an image element", () => {
    const out = html("![the map](https://tracker.example/pixel.png)");
    expect(out).not.toMatch(/<img/i);
    expect(out).toContain('href="https://tracker.example/pixel.png"');
    expect(out).toContain("Image from the web: the map");
  });

  it("refuses a javascript: link address", () => {
    expect(html("[go](javascript:alert(1))")).not.toContain("javascript:");
  });

  it("draws a task list as checkboxes that reflect each step", () => {
    const out = html("- [x] book\n- [ ] pack");
    expect(out.match(/type="checkbox"/g)).toHaveLength(2);
    expect(out).toMatch(/checked=""/);
  });
});

// Intent (task page spec): ticking a step rewrites its line, and rows show steps done like 1/3.
describe("steps", () => {
  const notes =
    "Trip\n\n- [x] book\n- [ ] pack\n  - [ ] socks\n\n```\n- [ ] not a step\n```\n\n1. [ ] go";

  it("counts steps done and in total, leaving code fences out", () => {
    expect(stepCount(notes)).toEqual({ done: 1, total: 4 });
    expect(stepCount("no steps here")).toEqual({ done: 0, total: 0 });
  });

  it("rewrites only the ticked line, in both directions", () => {
    const ticked = toggleStep(notes, 4);
    expect(ticked.split("\n")[3]).toBe("- [x] pack");
    expect(ticked.split("\n").filter((_l, i) => i !== 3)).toEqual(
      notes.split("\n").filter((_l, i) => i !== 3),
    );
    expect(toggleStep(ticked, 4)).toBe(notes);
    expect(toggleStep(notes, 3)).toContain("- [ ] book");
  });

  it("leaves a line that is not a step untouched", () => {
    expect(toggleStep(notes, 1)).toBe(notes);
    expect(toggleStep(notes, 8)).toBe(notes);
  });
});
