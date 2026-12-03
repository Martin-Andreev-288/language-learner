import { describe, it, expect } from "vitest";
import { parseAnnotated, stripAnnotations } from "./inline-annotations";

// Inline Translate writes a passage as `**word** (*translation*)`, and
// Inline Listen reads that text back: parseAnnotated to show it, and
// stripAnnotations to decide what is spoken. A translation that slips
// through stripAnnotations is read aloud as if it were part of the passage.

describe("parseAnnotated", () => {
    it("splits a passage into plain text and marked words with their translations", () => {
        expect(parseAnnotated("Ich **gehe** (*go*) nach **Hause** (*home*). Ende")).toEqual([
            { text: "Ich ", translation: null, marked: false },
            { text: "gehe", translation: "go", marked: true },
            { text: " nach ", translation: null, marked: false },
            { text: "Hause", translation: "home", marked: true },
            { text: ". Ende", translation: null, marked: false },
        ]);
    });

    // Inline Translate sends a marked word bare when translations are
    // hidden, or when it has none for that word.
    it("reads a marked word with no translation after it", () => {
        expect(parseAnnotated("nach **Hause**.")).toEqual([
            { text: "nach ", translation: null, marked: false },
            { text: "Hause", translation: null, marked: true },
            { text: ".", translation: null, marked: false },
        ]);
    });

    it("keeps a translation into several languages whole", () => {
        expect(parseAnnotated("**Haus** (*[en] house · [fr] maison*)")).toEqual([
            { text: "Haus", translation: "[en] house · [fr] maison", marked: true },
        ]);
    });

    it("reads a marked phrase, not only a single word", () => {
        expect(parseAnnotated("**find out** (*herausfinden*)")[0]).toEqual({
            text: "find out",
            translation: "herausfinden",
            marked: true,
        });
    });

    it("accepts the translation with no space before it, or several", () => {
        expect(parseAnnotated("**a**(*x*)")).toEqual([{ text: "a", translation: "x", marked: true }]);
        expect(parseAnnotated("**a**   (*x*)")).toEqual([{ text: "a", translation: "x", marked: true }]);
    });

    it("leaves a passage with no marks, or an unclosed one, as plain text", () => {
        expect(parseAnnotated("Nichts markiert.")).toEqual([
            { text: "Nichts markiert.", translation: null, marked: false },
        ]);
        expect(parseAnnotated("halb **offen")).toEqual([
            { text: "halb **offen", translation: null, marked: false },
        ]);
    });

    it("returns nothing for an empty passage", () => {
        expect(parseAnnotated("")).toEqual([]);
    });
});

describe("stripAnnotations", () => {
    it("keeps the words and drops the marks and translations", () => {
        expect(stripAnnotations("Ich **gehe** (*go*) nach **Hause** (*home*).")).toBe(
            "Ich gehe nach Hause.",
        );
    });

    // The passage Inline Translate started from is what should be spoken,
    // whichever words were marked and whether or not they had translations.
    it("gives back the original passage for any choice of marked words", () => {
        const words = ["Wir", "finden", "es", "heraus,", "dann", "gehen", "wir."];
        const original = words.join(" ");
        const markings = [[], [1], [0, 6], [1, 2, 3], words.map((_, i) => i)];

        for (const marked of markings) {
            const annotated = words
                .map((word, index) =>
                    marked.includes(index)
                        ? index % 2 === 0
                            ? `**${word}**`
                            : `**${word}** (*[en] ${word.length}*)`
                        : word,
                )
                .join(" ");
            expect(stripAnnotations(annotated)).toBe(original);
        }
    });
});
