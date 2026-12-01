import { readFileSync } from "fs";
import { join } from "path";
import {
  isValidKeycodeToken,
  parseKeymapFile,
  serializeKeymapFile,
  validateDefinitions,
  type ComboDefinition,
  type MacroDefinition,
  type TapDanceDefinition,
} from "../keymapFile";

const fixture = readFileSync(
  join(__dirname, "fixtures", "current.keymap"),
  "utf8",
);

/** The file from the first `keymap {` to the end: layers must never change. */
function layerPart(source: string): string {
  const index = source.indexOf("keymap {");
  expect(index).toBeGreaterThanOrEqual(0);
  return source.slice(index);
}

function macro(parsed: ReturnType<typeof parseKeymapFile>, name: string) {
  return parsed.behaviors.find(
    (def): def is MacroDefinition => def.kind === "macro" && def.name === name,
  );
}

function tapDance(parsed: ReturnType<typeof parseKeymapFile>, name: string) {
  return parsed.behaviors.find(
    (def): def is TapDanceDefinition =>
      def.kind === "tapdance" && def.name === name,
  );
}

describe("parseKeymapFile", () => {
  it("reads the macro, tap dance and combo of the current keymap", () => {
    const parsed = parseKeymapFile(fixture);

    const testMacro = macro(parsed, "test_macro");
    expect(testMacro).toBeDefined();
    expect(testMacro?.steps).toEqual(["T", "E", "S", "T"]);
    expect(testMacro?.waitMs).toBe(10);
    expect(testMacro?.tapMs).toBe(10);

    const testTd = tapDance(parsed, "test_td");
    expect(testTd).toBeDefined();
    expect(testTd?.bindings).toEqual(["N1", "N2"]);
    expect(testTd?.tappingTermMs).toBe(200);

    expect(parsed.combos).toHaveLength(1);
    expect(parsed.combos[0]).toMatchObject({
      name: "test_combo",
      timeoutMs: 50,
      keyPositions: [19, 20],
      binding: "ESC",
    });
  });

  it("derives 50 layer_0 labels in binding order", () => {
    const parsed = parseKeymapFile(fixture);
    expect(parsed.layer0Labels).toHaveLength(50);
    expect(parsed.layer0Labels[0]).toBe("ESC");
    expect(parsed.layer0Labels[19]).toBe("J");
    expect(parsed.layer0Labels[20]).toBe("K");
    // Position 39 is `&lt 0 GRAVE`; the label is the tap keycode.
    expect(parsed.layer0Labels[39]).toBe("GRAVE");
  });

  it("throws when the file has no root node", () => {
    expect(() => parseKeymapFile("keymap { };")).toThrow();
  });
});

describe("serializeKeymapFile round trip", () => {
  it("keeps layers byte-for-byte and definitions semantically equal", () => {
    const parsed = parseKeymapFile(fixture);
    const output = serializeKeymapFile(parsed, parsed.behaviors, parsed.combos);

    expect(layerPart(output)).toBe(layerPart(fixture));
    expect(output.startsWith("#include <behaviors.dtsi>")).toBe(true);

    const reparsed = parseKeymapFile(output);
    expect(reparsed.behaviors).toEqual(parsed.behaviors);
    expect(reparsed.combos).toEqual(parsed.combos);
    expect(reparsed.layer0Labels).toEqual(parsed.layer0Labels);
  });

  it("applies an edited macro without touching the layers", () => {
    const parsed = parseKeymapFile(fixture);
    const edited = parsed.behaviors.map((def) =>
      def.kind === "macro" && def.name === "test_macro"
        ? { ...def, steps: ["H", "LS(I)"], dirty: true }
        : def,
    );
    const output = serializeKeymapFile(parsed, edited, parsed.combos);
    expect(layerPart(output)).toBe(layerPart(fixture));

    const reparsed = parseKeymapFile(output);
    expect(macro(reparsed, "test_macro")?.steps).toEqual(["H", "LS(I)"]);
    // The untouched tap dance survives verbatim.
    expect(tapDance(reparsed, "test_td")?.bindings).toEqual(["N1", "N2"]);
  });

  it("adds a new definition and removes the combo", () => {
    const parsed = parseKeymapFile(fixture);
    const newMacro: MacroDefinition = {
      kind: "macro",
      name: "hello_macro",
      waitMs: 5,
      tapMs: 5,
      steps: ["H", "I"],
      extraProps: [],
      rawNode: null,
      dirty: true,
    };
    const output = serializeKeymapFile(
      parsed,
      [...parsed.behaviors, newMacro],
      [],
    );
    expect(layerPart(output)).toBe(layerPart(fixture));

    const reparsed = parseKeymapFile(output);
    expect(macro(reparsed, "hello_macro")?.steps).toEqual(["H", "I"]);
    expect(reparsed.combos).toEqual([]);
  });

  it("inserts definition blocks into a file that has none", () => {
    const withoutDefs = fixture.slice(fixture.indexOf("    keymap {"));
    const bare = `/ {\n${withoutDefs}`;
    const parsed = parseKeymapFile(bare);
    expect(parsed.behaviors).toEqual([]);
    expect(parsed.combos).toEqual([]);

    const combo: ComboDefinition = {
      kind: "combo",
      name: "esc_combo",
      timeoutMs: 50,
      keyPositions: [19, 20],
      binding: "ESC",
      extraProps: [],
      rawNode: null,
      dirty: true,
    };
    const output = serializeKeymapFile(parsed, [], [combo]);
    const reparsed = parseKeymapFile(output);
    expect(reparsed.combos).toHaveLength(1);
    expect(reparsed.combos[0].keyPositions).toEqual([19, 20]);
    expect(reparsed.layer0Labels).toHaveLength(50);
  });
});

describe("validateDefinitions", () => {
  const parsed = parseKeymapFile(fixture);

  it("accepts the current definitions", () => {
    expect(validateDefinitions(parsed.behaviors, parsed.combos, 50)).toEqual(
      [],
    );
  });

  it("flags duplicate and invalid names", () => {
    const dup: MacroDefinition = {
      kind: "macro",
      name: "test_td",
      waitMs: null,
      tapMs: null,
      steps: ["A"],
      extraProps: [],
      rawNode: null,
      dirty: true,
    };
    const errors = validateDefinitions(
      [...parsed.behaviors, dup],
      parsed.combos,
      50,
    );
    expect(errors).toContainEqual({ name: "test_td", code: "duplicate-name" });

    const bad: MacroDefinition = { ...dup, name: "bad-name" };
    const badErrors = validateDefinitions([bad], [], 50);
    expect(badErrors).toContainEqual({
      name: "bad-name",
      code: "invalid-name",
    });
  });

  it("flags empty steps, bad keycodes and too few combo positions", () => {
    const empty: MacroDefinition = {
      kind: "macro",
      name: "empty_macro",
      waitMs: null,
      tapMs: null,
      steps: [],
      extraProps: [],
      rawNode: null,
      dirty: true,
    };
    expect(validateDefinitions([empty], [], 50)).toContainEqual({
      name: "empty_macro",
      code: "empty-steps",
    });

    const badToken: MacroDefinition = { ...empty, steps: ["A B"] };
    expect(validateDefinitions([badToken], [], 50)).toContainEqual({
      name: "empty_macro",
      code: "invalid-keycode",
    });

    const combo: ComboDefinition = {
      kind: "combo",
      name: "solo_combo",
      timeoutMs: 50,
      keyPositions: [19],
      binding: "ESC",
      extraProps: [],
      rawNode: null,
      dirty: true,
    };
    expect(validateDefinitions([], [combo], 50)).toContainEqual({
      name: "solo_combo",
      code: "too-few-positions",
    });
  });
});

describe("isValidKeycodeToken", () => {
  it.each(["A", "N1", "LS(A)", "LS(LC(A))", "C_VOL_UP"])(
    "accepts %s",
    (token) => {
      expect(isValidKeycodeToken(token)).toBe(true);
    },
  );
  it.each(["", "A B", "LS(A", "()", "&kp A", "A,B"])("rejects %s", (token) => {
    expect(isValidKeycodeToken(token)).toBe(false);
  });
});
