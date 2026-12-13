// Playwright exits successfully if one tagged case disappears or is skipped.
export const requiredCases = [
  "authors, reorders, and saves blocks through the browser",
  "limits publication to admins and preserves public output after a later draft save",
];

export default class EditorSmokeReporter {
  passed = new Set();

  onTestEnd(test, result) {
    if (result.status === "passed" && test.expectedStatus === "passed") this.passed.add(test.title);
  }

  onEnd() {
    const missing = requiredCases.filter((title) => !this.passed.has(title));
    if (missing.length) {
      console.error("Required editor cases did not pass", missing);
      return { status: "failed" };
    }
  }
}
