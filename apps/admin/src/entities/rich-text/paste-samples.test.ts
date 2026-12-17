import { validateRichTextDocument } from "@lacecms/content";
import { expect, test } from "vitest";
import { wordSample, docsSample, tableSample, ordinarySample } from "./paste-samples.js";

test.each([wordSample, docsSample, tableSample, ordinarySample])(
  "clipboard example %# has a valid target",
  ({ expected }) => {
    expect(validateRichTextDocument(expected)).toEqual(expected);
  },
);
