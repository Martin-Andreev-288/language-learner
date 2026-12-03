import { describe, it, expect } from "vitest";
import { groupMarkedRuns, tokenizeWords } from "./clickable-words";

// Inline Translate renders a passage token by token so each word can be
// clicked, and marks are stored as token positions. The passage on screen
// has to be the passage pasted, and a marked phrase has to be the words
// the person marked — nothing more.

const words = (text: string) =>
    tokenizeWords(text)
        .filter((token) => token.isWord)
        .map((token) => token.text);

describe("tokenizeWords", () => {
    it("gives back the passage exactly when the tokens are joined", () => {
        for (const text of [
            "Ich gehe nach Hause.",
            "  Hallo,  Welt!\n\nNeue Zeile — ja?",
            "«Bonjour», dit-il. Привет, мир!",
            "",
        ]) {
            expect(
                tokenizeWords(text)
                    .map((token) => token.text)
                    .join(""),
            ).toBe(text);
        }
    });

    it("alternates between separators and words, starting with a separator", () => {
        const tokens = tokenizeWords("Hi there.");
        expect(tokens.map((token) => token.isWord)).toEqual([false, true, false, true, false]);
        expect(tokens.every((token, index) => token.isWord === (index % 2 === 1))).toBe(true);
    });

    it("keeps contractions, hyphenated words and elisions whole", () => {
        expect(words("don't stop, well-known l’eau!")).toEqual([
            "don't",
            "stop",
            "well-known",
            "l’eau",
        ]);
    });

    it("leaves punctuation and quotes outside the word", () => {
        expect(words("„Ja!“, sagte sie (leise).")).toEqual(["Ja", "sagte", "sie", "leise"]);
    });

    it("reads numbers, accented letters and Cyrillic as words", () => {
        expect(words("2024 Jahre, Tiếng Việt, Привет")).toEqual([
            "2024",
            "Jahre",
            "Tiếng",
            "Việt",
            "Привет",
        ]);
    });
});

describe("groupMarkedRuns", () => {
    // Token positions in "find out, then go": find=1, out=3, then=5, go=7.
    const tokens = tokenizeWords("find out, then go");

    it("turns one marked word into a run of its own", () => {
        expect(groupMarkedRuns(tokens, new Set([5]))).toEqual([
            { text: "then", startIndex: 5, endIndex: 5 },
        ]);
    });

    it("joins marked words separated only by a space into one phrase", () => {
        expect(groupMarkedRuns(tokens, new Set([1, 3]))).toEqual([
            { text: "find out", startIndex: 1, endIndex: 3 },
        ]);
    });

    it("stops a phrase at punctuation", () => {
        expect(groupMarkedRuns(tokens, new Set([1, 3, 5])).map((run) => run.text)).toEqual([
            "find out",
            "then",
        ]);
    });

    it("stops a phrase at an unmarked word", () => {
        const sentence = tokenizeWords("go and see");
        expect(groupMarkedRuns(sentence, new Set([1, 5])).map((run) => run.text)).toEqual([
            "go",
            "see",
        ]);
    });

    it("marks by position, so one 'the' is not every 'the'", () => {
        const sentence = tokenizeWords("the cat and the dog");
        expect(groupMarkedRuns(sentence, new Set([7]))).toEqual([
            { text: "the", startIndex: 7, endIndex: 7 },
        ]);
    });

    it("ignores a marked position that isn't a word", () => {
        expect(groupMarkedRuns(tokens, new Set([2, 4]))).toEqual([]);
    });

    it("returns nothing when nothing is marked", () => {
        expect(groupMarkedRuns(tokens, new Set())).toEqual([]);
    });
});
