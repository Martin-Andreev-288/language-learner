import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { describeClientError } from "./client-error";

const FALLBACK = "Couldn't save the note.";

// In a production build, a message thrown by a server action never reaches the
// browser: React's server-components client, which Next.js bundles, puts a
// fixed paragraph in its place. Read from the installed Next.js rather than
// copied here, so an upgrade that rewords it fails this test instead of
// showing that paragraph to users. Both bundlers carry their own copy.
const nextDir = dirname(createRequire(import.meta.url).resolve("next/package.json"));
const productionClients = ["turbopack", "webpack"].map((bundler) => [
  bundler,
  join(
    nextDir,
    "dist/compiled",
    `react-server-dom-${bundler}`,
    "cjs",
    `react-server-dom-${bundler}-client.browser.production.js`,
  ),
]);

function hiddenMessageIn(file: string): string {
  const found = readFileSync(file, "utf8").match(
    /"(An error occurred in the Server Components render\.[^"]*)"/,
  );
  if (!found) {
    throw new Error(
      `No hidden-error message found in ${file}. Check what a server action's ` +
        "error says in a production build now, and update lib/client-error.ts.",
    );
  }
  return found[1];
}

describe("describeClientError", () => {
  // In development, and for anything the action meant the user to read.
  it("shows the error's own message, trimmed", () => {
    expect(describeClientError(new Error("  Folder not found \n"), FALLBACK)).toBe(
      "Folder not found",
    );
  });

  it.each(productionClients)(
    "shows the fallback instead of the message production builds put in its place (%s)",
    (_, file) => {
      const hidden = hiddenMessageIn(file);
      expect(describeClientError(new Error(hidden), FALLBACK)).toBe(FALLBACK);
    },
  );

  it.each(["", "   \n"])("shows the fallback for an error whose message is %j", (message) => {
    expect(describeClientError(new Error(message), FALLBACK)).toBe(FALLBACK);
  });

  // `throw` accepts anything, and only an Error's message is worth showing.
  it.each([
    ["a string", "Folder not found"],
    ["null", null],
    ["undefined", undefined],
    ["an object with a message", { message: "Folder not found" }],
    ["a number", 42],
  ])("shows the fallback when %s was thrown", (_, thrown) => {
    expect(describeClientError(thrown, FALLBACK)).toBe(FALLBACK);
  });
});
