import { describe, expect, it } from "vitest";

import {
  buildIngredientSpeechLines,
  buildStepSpeechLines,
  speechLanguageTag,
  voicesForLanguage,
} from "./recipe-speech";

describe("speechLanguageTag", () => {
  it("maps known recipe language codes to full BCP-47 tags", () => {
    expect(speechLanguageTag("he")).toBe("he-IL");
    expect(speechLanguageTag("EN")).toBe("en-US");
    expect(speechLanguageTag("he_IL")).toBe("he-IL");
    expect(speechLanguageTag("fr")).toBe("fr");
    expect(speechLanguageTag("  ")).toBe("he-IL");
  });
});

describe("voicesForLanguage", () => {
  it("keeps same-language voices and puts the exact tag first", () => {
    const voices = [
      { name: "English", lang: "en-US" },
      { name: "Hebrew legacy", lang: "he" },
      { name: "Hebrew exact", lang: "he-IL" },
      { name: "Hebrew underscore", lang: "he_IL" },
    ];

    expect(voicesForLanguage(voices, "he").map((voice) => voice.name)).toEqual([
      "Hebrew exact",
      "Hebrew underscore",
      "Hebrew legacy",
    ]);
  });

  it("returns an empty list when the device has no voice for the language", () => {
    expect(voicesForLanguage([{ lang: "en-US" }], "he")).toEqual([]);
  });
});

describe("buildIngredientSpeechLines", () => {
  it("speaks the formatted amount, name, optional marker, and notes", () => {
    expect(
      buildIngredientSpeechLines([
        {
          id: "i1",
          name: "קמח",
          quantity: "2",
          unit: "כוסות",
          originalQuantityText: null,
          notes: "מנופה",
          isOptional: false,
        },
        {
          id: "i2",
          name: "מלח",
          quantity: null,
          unit: null,
          originalQuantityText: null,
          notes: null,
          isOptional: true,
        },
      ]),
    ).toEqual([
      { id: "i1", text: "2 כוסות קמח, מנופה" },
      { id: "i2", text: "מלח, אופציונלי" },
    ]);
  });

  it("prefers the verbatim quantity and skips blank rows", () => {
    expect(
      buildIngredientSpeechLines([
        {
          id: "i1",
          name: "שמן זית",
          quantity: null,
          unit: null,
          originalQuantityText: "חופן",
          notes: null,
          isOptional: false,
        },
        {
          id: "i2",
          name: "   ",
          quantity: null,
          unit: null,
          originalQuantityText: null,
          notes: null,
          isOptional: false,
        },
      ]),
    ).toEqual([{ id: "i1", text: "חופן שמן זית" }]);
  });
});

describe("buildStepSpeechLines", () => {
  it("reads the step text followed by duration, temperature, and notes", () => {
    expect(
      buildStepSpeechLines([
        {
          id: "s1",
          text: "לאפות את העוגה",
          durationMinutes: 25,
          temperatureValue: "180",
          temperatureUnit: "°C",
          notes: "עד שקיסם יוצא יבש",
        },
        {
          id: "s2",
          text: "לערבב היטב",
          durationMinutes: null,
          temperatureValue: null,
          temperatureUnit: null,
          notes: null,
        },
      ]),
    ).toEqual([
      { id: "s1", text: "לאפות את העוגה. 25 דקות. 180 °C. עד שקיסם יוצא יבש" },
      { id: "s2", text: "לערבב היטב" },
    ]);
  });
});
