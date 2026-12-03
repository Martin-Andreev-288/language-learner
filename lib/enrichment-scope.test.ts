// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const STORAGE_KEY = "vocabulary-enrich:scope";

// The module caches the scope it read, so each test loads a fresh copy.
async function freshModule() {
    vi.resetModules();
    return import("./enrichment-scope");
}

beforeEach(() => {
    window.localStorage.clear();
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe("the enrichment scope", () => {
    it("starts as the words' own language on a browser that has never chosen", async () => {
        const { readEnrichmentScope, readDefaultEnrichmentScope } = await freshModule();
        expect(readEnrichmentScope()).toBe("own");
        expect(readDefaultEnrichmentScope()).toBe("own");
    });

    it("reads back a stored choice", async () => {
        window.localStorage.setItem(STORAGE_KEY, "both");
        const { readEnrichmentScope } = await freshModule();
        expect(readEnrichmentScope()).toBe("both");
    });

    it("ignores a stored value that isn't a scope", async () => {
        window.localStorage.setItem(STORAGE_KEY, "everything");
        const { readEnrichmentScope } = await freshModule();
        expect(readEnrichmentScope()).toBe("own");
    });

    it("remembers a new choice, tells subscribers, and keeps it for a later visit", async () => {
        const first = await freshModule();
        const listener = vi.fn();
        first.subscribeToEnrichmentScope(listener);

        first.writeEnrichmentScope("translated");

        expect(first.readEnrichmentScope()).toBe("translated");
        expect(listener).toHaveBeenCalledTimes(1);
        expect((await freshModule()).readEnrichmentScope()).toBe("translated");
    });

    it("still applies a choice for now when storage refuses to save it", async () => {
        const { readEnrichmentScope, writeEnrichmentScope } = await freshModule();
        vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
            throw new Error("QuotaExceededError");
        });

        writeEnrichmentScope("both");

        expect(readEnrichmentScope()).toBe("both");
        expect((await freshModule()).readEnrichmentScope()).toBe("own");
    });
});
