// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readRecentLanguages, recordRecentLanguage } from "./recent-languages";

const STORAGE_KEY = "language-picker:recent";

beforeEach(() => {
    window.localStorage.clear();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("recordRecentLanguage", () => {
    it("puts the newest pick first, and remembers it", () => {
        recordRecentLanguage("German");
        expect(recordRecentLanguage("French")).toEqual(["French", "German"]);
        expect(readRecentLanguages()).toEqual(["French", "German"]);
    });

    it("moves a language already on the list to the front instead of repeating it", () => {
        ["German", "French", "Italian"].forEach(recordRecentLanguage);
        expect(recordRecentLanguage("German")).toEqual(["German", "Italian", "French"]);
    });

    it("counts a different capitalisation as the same language, keeping the new spelling", () => {
        recordRecentLanguage("german");
        expect(recordRecentLanguage("German")).toEqual(["German"]);
    });

    it("keeps five, dropping the oldest", () => {
        ["A", "B", "C", "D", "E", "F"].forEach(recordRecentLanguage);
        expect(readRecentLanguages()).toEqual(["F", "E", "D", "C", "B"]);
    });

    it("trims the name, and ignores one that is only spaces", () => {
        recordRecentLanguage("  German  ");
        expect(recordRecentLanguage("   ")).toEqual(["German"]);
    });

    // Remembering recents is a convenience; a full or blocked storage must
    // not turn picking a language into an error.
    it("still returns the updated list when storage refuses to save", () => {
        recordRecentLanguage("German");
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new Error("QuotaExceededError");
        });
        expect(recordRecentLanguage("French")).toEqual(["French", "German"]);
        expect(readRecentLanguages()).toEqual(["German"]);
    });
});

describe("readRecentLanguages", () => {
    it("is empty before anything has been picked", () => {
        expect(readRecentLanguages()).toEqual([]);
    });

    it.each([
        ["broken JSON", "[\"German\""],
        ["an object", '{"0":"German"}'],
    ])("is empty for %s", (_label, raw) => {
        window.localStorage.setItem(STORAGE_KEY, raw);
        expect(readRecentLanguages()).toEqual([]);
    });

    it("skips entries that aren't names, and reads at most five", () => {
        window.localStorage.setItem(
            STORAGE_KEY,
            JSON.stringify(["A", 1, null, "B", "C", "D", "E", "F"]),
        );
        expect(readRecentLanguages()).toEqual(["A", "B", "C", "D", "E"]);
    });
});
