// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from "vitest";
import {
    CONFIGURABLE_COLUMNS,
    DEFAULT_COLUMN_LAYOUT,
    moveColumn,
    toggleColumn,
    type ColumnSetting,
} from "./vocabulary-columns";

const STORAGE_KEY = "vocabulary-table:columns";

// The module caches the layout it read, so each test that reads storage
// loads a fresh copy of it. Otherwise the first test's answer is every
// later test's answer.
async function freshModule() {
    vi.resetModules();
    return import("./vocabulary-columns");
}

function store(value: unknown) {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
}

const keys = (layout: ColumnSetting[]) => layout.map((column) => column.key);

beforeEach(() => {
    window.localStorage.clear();
});

describe("moveColumn", () => {
    const layout = DEFAULT_COLUMN_LAYOUT.slice(0, 3);

    it("swaps a column with its neighbour", () => {
        expect(keys(moveColumn(layout, 0, 1))).toEqual(["language", "translations", "level"]);
        expect(keys(moveColumn(layout, 2, -1))).toEqual(["translations", "level", "language"]);
    });

    it("does nothing past either end", () => {
        expect(moveColumn(layout, 0, -1)).toBe(layout);
        expect(moveColumn(layout, 2, 1)).toBe(layout);
    });

    it("leaves the layout it was given untouched", () => {
        moveColumn(layout, 0, 1);
        expect(keys(layout)).toEqual(["translations", "language", "level"]);
    });
});

describe("toggleColumn", () => {
    it("hides one column and nothing else", () => {
        const next = toggleColumn(DEFAULT_COLUMN_LAYOUT, "level");
        expect(next.filter((column) => !column.visible).map((c) => c.key)).toEqual(["level"]);
        expect(keys(next)).toEqual(keys(DEFAULT_COLUMN_LAYOUT));
    });

    it("shows it again on a second toggle", () => {
        const twice = toggleColumn(toggleColumn(DEFAULT_COLUMN_LAYOUT, "level"), "level");
        expect(twice).toEqual(DEFAULT_COLUMN_LAYOUT);
    });
});

describe("readColumnLayout", () => {
    it("shows every column, in the default order, when nothing is stored", async () => {
        const { readColumnLayout } = await freshModule();
        const layout = readColumnLayout();
        expect(keys(layout)).toEqual([...CONFIGURABLE_COLUMNS]);
        expect(layout.every((column) => column.visible)).toBe(true);
    });

    it("keeps the stored order and the stored hidden columns", async () => {
        const stored = [
            { key: "level", visible: true },
            { key: "translations", visible: false },
        ];
        store([...stored, ...DEFAULT_COLUMN_LAYOUT.filter((c) => c.key !== "level" && c.key !== "translations")]);
        const { readColumnLayout } = await freshModule();
        expect(readColumnLayout().slice(0, 2)).toEqual(stored);
    });

    // The reason this reads through a reconcile step rather than trusting
    // the stored array: a layout saved before a column existed would
    // otherwise hide that column forever.
    it("adds a column the stored layout has never heard of, shown, at the end", async () => {
        store([
            { key: "level", visible: false },
            { key: "language", visible: true },
        ]);
        const { readColumnLayout } = await freshModule();
        const layout = readColumnLayout();

        expect(keys(layout).slice(0, 2)).toEqual(["level", "language"]);
        expect(keys(layout).sort()).toEqual([...CONFIGURABLE_COLUMNS].sort());
        expect(layout.slice(2).every((column) => column.visible)).toBe(true);
    });

    it("forgets a column that no longer exists, such as the old single translation", async () => {
        store([
            { key: "translation", visible: true },
            { key: "level", visible: true },
        ]);
        const { readColumnLayout } = await freshModule();
        expect(keys(readColumnLayout())).not.toContain("translation");
        expect(keys(readColumnLayout())[0]).toBe("level");
    });

    it("keeps the first of a repeated column and skips entries that aren't columns", async () => {
        store([
            { key: "level", visible: false },
            { key: "level", visible: true },
            null,
            "language",
            { visible: true },
        ]);
        const { readColumnLayout } = await freshModule();
        const layout = readColumnLayout();
        expect(layout.filter((column) => column.key === "level")).toEqual([
            { key: "level", visible: false },
        ]);
        expect(layout).toHaveLength(CONFIGURABLE_COLUMNS.length);
    });

    it("treats a column with no visibility recorded as shown", async () => {
        store([{ key: "level" }]);
        const { readColumnLayout } = await freshModule();
        expect(readColumnLayout()[0]).toEqual({ key: "level", visible: true });
    });

    it.each([
        ["broken JSON", "[{"],
        ["an object", '{"key":"level"}'],
        ["a string", '"level"'],
    ])("falls back to the default layout for %s", async (_label, raw) => {
        window.localStorage.setItem(STORAGE_KEY, raw);
        const { readColumnLayout } = await freshModule();
        expect(readColumnLayout()).toEqual(DEFAULT_COLUMN_LAYOUT);
    });

    // useSyncExternalStore compares snapshots by identity, so a new array
    // on every read would re-render the table without end.
    it("hands back the same array on every read", async () => {
        store([{ key: "level", visible: false }]);
        const { readColumnLayout } = await freshModule();
        expect(readColumnLayout()).toBe(readColumnLayout());
    });
});

describe("writeColumnLayout", () => {
    it("is what the next read returns, and what a later visit reads back", async () => {
        const hidden = toggleColumn(DEFAULT_COLUMN_LAYOUT, "synonyms");
        const first = await freshModule();
        first.writeColumnLayout(hidden);
        expect(first.readColumnLayout()).toBe(hidden);

        const later = await freshModule();
        expect(later.readColumnLayout()).toEqual(hidden);
    });

    it("tells every subscriber, until it unsubscribes", async () => {
        const { writeColumnLayout, subscribeToColumnLayout } = await freshModule();
        const listener = vi.fn();
        const unsubscribe = subscribeToColumnLayout(listener);

        writeColumnLayout(DEFAULT_COLUMN_LAYOUT);
        unsubscribe();
        writeColumnLayout(DEFAULT_COLUMN_LAYOUT);

        expect(listener).toHaveBeenCalledTimes(1);
    });
});
