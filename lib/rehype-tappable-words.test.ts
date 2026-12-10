import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeTappableWords from "./rehype-tappable-words";

// The Notes preview's Markdown setup (react-markdown with GitHub's extensions),
// rendered to HTML so the result can be compared as text. Without the plugin,
// it is what the preview would show if no word were tappable.
function render(markdown: string, { tappable = true } = {}) {
  const rehypePlugins: Options["rehypePlugins"] = tappable
    ? [[rehypeTappableWords, { className: "word tap" }]]
    : [];
  return renderToStaticMarkup(
    createElement(ReactMarkdown, { remarkPlugins: [remarkGfm], rehypePlugins }, markdown),
  );
}

// One tappable word, exactly as the plugin writes it.
const WORD = /<span data-word="" class="word tap">([^<]*)<\/span>/g;

const tappableWords = (markdown: string) =>
  Array.from(render(markdown).matchAll(WORD), (match) => match[1]);

describe("rehypeTappableWords", () => {
  // The preview's tap handler looks for the nearest `[data-word]`, so the
  // attribute is what makes a word tappable at all.
  it("wraps each word in a span of its own, with the attribute and classes given", () => {
    expect(render("Ich bin müde.")).toBe(
      "<p>" +
        '<span data-word="" class="word tap">Ich</span> ' +
        '<span data-word="" class="word tap">bin</span> ' +
        '<span data-word="" class="word tap">müde</span>.' +
        "</p>",
    );
  });

  it("keeps punctuation, quotes and brackets outside the words", () => {
    expect(tappableWords("„Ja“, sagte er (leise) – fast.")).toEqual([
      "Ja",
      "sagte",
      "er",
      "leise",
      "fast",
    ]);
  });

  // A note is Markdown, and its words can sit inside any of it.
  it.each([
    ["a heading", "## Neue Wörter", ["Neue", "Wörter"]],
    ["bold and italic text", "**sehr** und *müde*", ["sehr", "und", "müde"]],
    ["struck-through text", "~~alt~~ neu", ["alt", "neu"]],
    ["a nested list", "- eins\n  - zwei", ["eins", "zwei"]],
    ["a numbered list", "1. erste\n2. zweite", ["erste", "zweite"]],
    ["a task list", "- [x] lernen", ["lernen"]],
    ["a table's header and cells", "| Haus |\n| --- |\n| Baum |", ["Haus", "Baum"]],
    ["a quote", "> Guten Morgen", ["Guten", "Morgen"]],
    ["two lines joined by a line break", "eins  \nzwei", ["eins", "zwei"]],
  ])("reaches the words in %s", (_, markdown, expected) => {
    expect(tappableWords(markdown)).toEqual(expected);
  });

  // Code is code, not language, and the words of a link are for following
  // it. "vor" in front shows that the plugin did run on each note.
  it.each([
    ["inline code", "vor `npm run dev`"],
    ["a fenced code block", "vor\n\n```\nconst haus = 1;\n```"],
    ["an indented code block", "vor\n\n    const haus = 1;"],
    ["a link", "vor [ein Link](https://example.com)"],
    ["a link with bold text inside", "vor [ein **fetter** Link](https://example.com)"],
    ["a bare web address", "vor https://example.com/haus"],
    ["a www address", "vor www.example.com"],
  ])("leaves %s whole", (_, markdown) => {
    expect(tappableWords(markdown)).toEqual(["vor"]);
  });

  it("gives nothing for an empty note", () => {
    expect(render("")).toBe("");
  });
});

// The plugin may add the word wrappers and nothing else. The preview is the
// user's own note, and the sentence sent with a tapped word is read from the
// same text, so a dropped full stop or quote would change both what they read
// and what the lookup is told.
describe("everything around the words", () => {
  const note = [
    "# Wörter für Montag",
    "",
    'Er sagte:  "Gehen wir?"  –   & ging <schnell>.',
    "",
    "- **fett**, *kursiv* und ~~weg~~",
    "  - [x] ein [Link](https://example.com) und `npm run dev`",
    "",
    "| Wort | Bedeutung |",
    "| ---- | --------- |",
    "| Haus | house     |",
    "",
    "> Zeile eins  ",
    "> Zeile zwei",
    "",
    "![ein Bild](bild.png) und www.example.com",
    "",
    "```",
    "  const a  =  1;",
    "```",
  ].join("\n");

  it("comes out exactly as it would without the plugin, wrappers aside", () => {
    const tappable = render(note);
    expect(tappable).toMatch(WORD);
    expect(tappable.replace(WORD, "$1")).toBe(render(note, { tappable: false }));
  });
});
