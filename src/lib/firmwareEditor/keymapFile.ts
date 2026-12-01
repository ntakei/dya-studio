/**
 * Parser / serializer for the definition blocks of a ZMK `.keymap` file.
 *
 * The firmware editor only ever rewrites the *definitions* — the
 * `zmk,behavior-macro` and `zmk,behavior-tap-dance` nodes inside the
 * top-level `behaviors { ... }` block and the combo nodes inside the
 * `combos { ... }` block. Everything else (the `#include` lines, the whole
 * `keymap { ... }` block with every layer) is carried over byte-for-byte.
 *
 * Round-trip guarantee: parsing a file and serializing it again without
 * edits reproduces the definitions with the same meaning. Untouched
 * definition nodes are emitted from their original source text, so
 * properties this module does not model survive an edit of a sibling
 * definition. A definition node is regenerated from its model only after
 * the UI marks it edited (`dirty`), and regeneration carries the node's
 * unmodelled property lines over (`extraProps`).
 */

export interface MacroDefinition {
  kind: "macro";
  name: string;
  waitMs: number | null;
  tapMs: number | null;
  /** Keycode tokens, one per step, e.g. "T" or "LS(A)". */
  steps: string[];
  /** Unmodelled property lines (`key = value;`) kept verbatim. */
  extraProps: string[];
  /** Original node text; emitted verbatim while the definition is clean. */
  rawNode: string | null;
  dirty: boolean;
}

export interface TapDanceDefinition {
  kind: "tapdance";
  name: string;
  tappingTermMs: number | null;
  /** Keycode tokens indexed by tap count (first entry = single tap). */
  bindings: string[];
  extraProps: string[];
  rawNode: string | null;
  dirty: boolean;
}

export interface ComboDefinition {
  kind: "combo";
  name: string;
  timeoutMs: number | null;
  keyPositions: number[];
  /** Keycode token produced by the combo, e.g. "ESC". */
  binding: string;
  extraProps: string[];
  rawNode: string | null;
  dirty: boolean;
}

/** A behavior node whose compatible is not macro / tap-dance. Never edited. */
export interface RawBehaviorDefinition {
  kind: "raw";
  name: string;
  rawNode: string;
}

export type BehaviorDefinition =
  | MacroDefinition
  | TapDanceDefinition
  | RawBehaviorDefinition;

export type Definition = MacroDefinition | TapDanceDefinition | ComboDefinition;

export interface ParsedKeymap {
  source: string;
  /** Behavior definitions in file order (macros, tap dances, raw nodes). */
  behaviors: BehaviorDefinition[];
  combos: ComboDefinition[];
  /** Display labels for the 50 positions of layer_0, in binding order. */
  layer0Labels: string[];
}

const MACRO_COMPATIBLE = "zmk,behavior-macro";
const TAP_DANCE_COMPATIBLE = "zmk,behavior-tap-dance";

/* ------------------------------------------------------------------ */
/* Low-level devicetree scanning                                       */
/* ------------------------------------------------------------------ */

interface BlockSpan {
  /** Index of the `{` that opens the block. */
  open: number;
  /** Index just past the matching `}`. */
  end: number;
}

/** Find the brace-balanced block whose `{` is at or after `from`. */
function blockSpan(source: string, from: number): BlockSpan | null {
  const open = source.indexOf("{", from);
  if (open < 0) return null;
  let depth = 0;
  let inString = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return { open, end: i + 1 };
    }
  }
  return null;
}

/** Locate a named child block (`name { ... }`) inside a parent span. */
function findChildBlock(
  source: string,
  parent: BlockSpan,
  name: string,
): (BlockSpan & { nameStart: number }) | null {
  const pattern = new RegExp(`\\b${name}\\s*\\{`);
  const inner = source.slice(parent.open, parent.end);
  const match = pattern.exec(inner);
  if (!match) return null;
  const span = blockSpan(source, parent.open + match.index);
  if (!span) return null;
  return { ...span, nameStart: parent.open + match.index };
}

interface ChildNode {
  name: string;
  /** Full node text, from the (optional) label through the closing `};`. */
  text: string;
  /** Text between the node's braces. */
  body: string;
}

/** Split a block body into its direct child nodes, in order. */
function childNodes(blockBody: string): ChildNode[] {
  const nodes: ChildNode[] = [];
  const pattern = /(?:([A-Za-z0-9_]+)\s*:\s*)?([A-Za-z0-9_]+)\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(blockBody)) !== null) {
    const span = blockSpan(blockBody, match.index);
    if (!span) break;
    let end = span.end;
    if (blockBody[end] === ";") end++;
    nodes.push({
      name: match[2],
      text: blockBody.slice(match.index, end),
      body: blockBody.slice(span.open + 1, span.end - 1),
    });
    pattern.lastIndex = end;
  }
  return nodes;
}

/* ------------------------------------------------------------------ */
/* Property extraction                                                 */
/* ------------------------------------------------------------------ */

function numberProp(body: string, key: string): number | null {
  const match = new RegExp(`${key}\\s*=\\s*<\\s*(\\d+)\\s*>\\s*;`).exec(body);
  return match ? Number(match[1]) : null;
}

function stringProp(body: string, key: string): string | null {
  const match = new RegExp(`${key}\\s*=\\s*"([^"]*)"\\s*;`).exec(body);
  return match ? match[1] : null;
}

/** Split a `bindings = <...>, <...>;` value into its `<...>` group bodies. */
function bindingGroups(body: string): string[] {
  const match = /bindings\s*=\s*([\s\S]*?);/.exec(body);
  if (!match) return [];
  const groups: string[] = [];
  const groupPattern = /<([^<>]*)>/g;
  let group: RegExpExecArray | null;
  while ((group = groupPattern.exec(match[1])) !== null) {
    groups.push(group[1].trim());
  }
  return groups;
}

/** Keycode token of a `&kp TOKEN` group; the raw group text otherwise. */
function groupToKeycode(group: string): string {
  const match = /^&kp\s+(.+)$/.exec(group);
  return match ? match[1].trim() : group;
}

function numberListProp(body: string, key: string): number[] {
  const match = new RegExp(`${key}\\s*=\\s*<([\\d\\s]+)>\\s*;`).exec(body);
  if (!match) return [];
  return match[1]
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0)
    .map(Number);
}

const MODELED_PROPS = new Set([
  "compatible",
  "#binding-cells",
  "wait-ms",
  "tap-ms",
  "tapping-term-ms",
  "timeout-ms",
  "key-positions",
  "bindings",
]);

/** Property lines of a node body that this module does not model. */
function extraProps(body: string): string[] {
  const props: string[] = [];
  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();
    const match = /^([#A-Za-z0-9_-]+)\s*=/.exec(line);
    if (match && line.endsWith(";") && !MODELED_PROPS.has(match[1])) {
      props.push(line);
    }
  }
  return props;
}

/* ------------------------------------------------------------------ */
/* Parsing                                                             */
/* ------------------------------------------------------------------ */

function parseBehaviorNode(node: ChildNode): BehaviorDefinition {
  const compatible = stringProp(node.body, "compatible");
  if (compatible === MACRO_COMPATIBLE) {
    return {
      kind: "macro",
      name: node.name,
      waitMs: numberProp(node.body, "wait-ms"),
      tapMs: numberProp(node.body, "tap-ms"),
      steps: bindingGroups(node.body).map(groupToKeycode),
      extraProps: extraProps(node.body),
      rawNode: node.text,
      dirty: false,
    };
  }
  if (compatible === TAP_DANCE_COMPATIBLE) {
    return {
      kind: "tapdance",
      name: node.name,
      tappingTermMs: numberProp(node.body, "tapping-term-ms"),
      bindings: bindingGroups(node.body).map(groupToKeycode),
      extraProps: extraProps(node.body),
      rawNode: node.text,
      dirty: false,
    };
  }
  return { kind: "raw", name: node.name, rawNode: node.text };
}

function parseComboNode(node: ChildNode): ComboDefinition {
  const groups = bindingGroups(node.body);
  return {
    kind: "combo",
    name: node.name,
    timeoutMs: numberProp(node.body, "timeout-ms"),
    keyPositions: numberListProp(node.body, "key-positions"),
    binding: groups.length > 0 ? groupToKeycode(groups[0]) : "",
    extraProps: extraProps(node.body),
    rawNode: node.text,
    dirty: false,
  };
}

/** Split layer bindings text into individual `&behavior args` entries. */
function splitBindings(bindingsInner: string): string[] {
  return bindingsInner
    .split(/(?=&)/)
    .map((part) => part.trim())
    .filter((part) => part.startsWith("&"));
}

/** Short display label for one layer_0 binding. */
export function bindingLabel(binding: string): string {
  const tokens = binding.split(/\s+/);
  const behavior = tokens[0];
  if (behavior === "&trans") return "Trans";
  if (behavior === "&none") return "None";
  if (behavior === "&lt" && tokens.length >= 3) return tokens[2];
  return tokens[tokens.length - 1] ?? binding;
}

function layer0Labels(source: string, root: BlockSpan): string[] {
  const keymap = findChildBlock(source, root, "keymap");
  if (!keymap) return [];
  const layer = findChildBlock(source, keymap, "layer_0");
  if (!layer) return [];
  const layerBody = source.slice(layer.open, layer.end);
  const match = /bindings\s*=\s*<([\s\S]*?)>\s*;/.exec(layerBody);
  if (!match) return [];
  return splitBindings(match[1]).map(bindingLabel);
}

/**
 * Parse a `.keymap` file. Throws when the file has no root `/ { ... }`
 * node, since nothing else in the file can be located reliably then.
 */
export function parseKeymapFile(source: string): ParsedKeymap {
  const rootMatch = /\/\s*\{/.exec(source);
  if (!rootMatch) {
    throw new Error("keymap file has no root node");
  }
  const root = blockSpan(source, rootMatch.index);
  if (!root) {
    throw new Error("keymap file root node is not closed");
  }

  const behaviors: BehaviorDefinition[] = [];
  const behaviorsBlock = findChildBlock(source, root, "behaviors");
  if (behaviorsBlock) {
    const body = source.slice(behaviorsBlock.open + 1, behaviorsBlock.end - 1);
    for (const node of childNodes(body)) {
      behaviors.push(parseBehaviorNode(node));
    }
  }

  const combos: ComboDefinition[] = [];
  const combosBlock = findChildBlock(source, root, "combos");
  if (combosBlock) {
    const body = source.slice(combosBlock.open + 1, combosBlock.end - 1);
    for (const node of childNodes(body)) {
      combos.push(parseComboNode(node));
    }
  }

  return {
    source,
    behaviors,
    combos,
    layer0Labels: layer0Labels(source, root),
  };
}

/* ------------------------------------------------------------------ */
/* Serialization                                                       */
/* ------------------------------------------------------------------ */

/** Indent of a top-level block inside `/ { ... }` (the block keyword itself
 * inherits the indentation already present on its line). */
const BLOCK_INDENT = "    ";
/** Indent of a definition node inside a block. */
const NODE_INDENT = "        ";
/** Indent of a property line inside a definition node. */
const PROP_INDENT = "            ";

function renderExtraProps(props: string[]): string[] {
  return props.map((prop) => `${PROP_INDENT}${prop}`);
}

function renderMacro(def: MacroDefinition): string {
  const lines = [
    `${NODE_INDENT}${def.name}: ${def.name} {`,
    `${PROP_INDENT}compatible = "${MACRO_COMPATIBLE}";`,
    `${PROP_INDENT}#binding-cells = <0>;`,
  ];
  if (def.waitMs !== null) {
    lines.push(`${PROP_INDENT}wait-ms = <${def.waitMs}>;`);
  }
  if (def.tapMs !== null) {
    lines.push(`${PROP_INDENT}tap-ms = <${def.tapMs}>;`);
  }
  lines.push(...renderExtraProps(def.extraProps));
  const groups = def.steps.map((step) => `<&kp ${step}>`).join(", ");
  lines.push(`${PROP_INDENT}bindings = ${groups};`);
  lines.push(`${NODE_INDENT}};`);
  return lines.join("\n");
}

function renderTapDance(def: TapDanceDefinition): string {
  const lines = [
    `${NODE_INDENT}${def.name}: ${def.name} {`,
    `${PROP_INDENT}compatible = "${TAP_DANCE_COMPATIBLE}";`,
    `${PROP_INDENT}#binding-cells = <0>;`,
  ];
  if (def.tappingTermMs !== null) {
    lines.push(`${PROP_INDENT}tapping-term-ms = <${def.tappingTermMs}>;`);
  }
  lines.push(...renderExtraProps(def.extraProps));
  const groups = def.bindings.map((token) => `<&kp ${token}>`).join(", ");
  lines.push(`${PROP_INDENT}bindings = ${groups};`);
  lines.push(`${NODE_INDENT}};`);
  return lines.join("\n");
}

function renderCombo(def: ComboDefinition): string {
  const lines = [`${NODE_INDENT}${def.name} {`];
  if (def.timeoutMs !== null) {
    lines.push(`${PROP_INDENT}timeout-ms = <${def.timeoutMs}>;`);
  }
  lines.push(`${PROP_INDENT}key-positions = <${def.keyPositions.join(" ")}>;`);
  lines.push(...renderExtraProps(def.extraProps));
  lines.push(`${PROP_INDENT}bindings = <&kp ${def.binding}>;`);
  lines.push(`${NODE_INDENT}};`);
  return lines.join("\n");
}

function renderBehaviorNode(def: BehaviorDefinition): string {
  if (def.kind === "raw") return `${NODE_INDENT}${def.rawNode.trim()}`;
  if (!def.dirty && def.rawNode) return `${NODE_INDENT}${def.rawNode.trim()}`;
  return def.kind === "macro" ? renderMacro(def) : renderTapDance(def);
}

function renderBehaviorsBlock(behaviors: BehaviorDefinition[]): string {
  const rendered = behaviors.map(renderBehaviorNode);
  return `behaviors {\n${rendered.join("\n\n")}${rendered.length ? "\n" : ""}${BLOCK_INDENT}};`;
}

function renderComboNode(def: ComboDefinition): string {
  if (!def.dirty && def.rawNode) return `${NODE_INDENT}${def.rawNode.trim()}`;
  return renderCombo(def);
}

function renderCombosBlock(combos: ComboDefinition[]): string {
  const parts = [
    `${NODE_INDENT}compatible = "zmk,combos";`,
    ...combos.map(renderComboNode),
  ];
  return `combos {\n${parts.join("\n\n")}\n${BLOCK_INDENT}};`;
}

/**
 * Produce the updated file contents with the given definitions.
 *
 * Only the `behaviors` and `combos` blocks are rewritten; the rest of the
 * file — in particular every layer binding — is preserved byte-for-byte.
 */
export function serializeKeymapFile(
  parsed: ParsedKeymap,
  behaviors: BehaviorDefinition[],
  combos: ComboDefinition[],
): string {
  const source = parsed.source;
  const rootMatch = /\/\s*\{/.exec(source);
  if (!rootMatch) throw new Error("keymap file has no root node");
  const root = blockSpan(source, rootMatch.index);
  if (!root) throw new Error("keymap file root node is not closed");

  const behaviorsBlock = findChildBlock(source, root, "behaviors");
  const combosBlock = findChildBlock(source, root, "combos");
  const keymapBlock = findChildBlock(source, root, "keymap");

  const behaviorsText = renderBehaviorsBlock(behaviors);
  const combosText = renderCombosBlock(combos);

  interface Edit {
    start: number;
    end: number;
    text: string;
  }
  const edits: Edit[] = [];
  const insertBefore = keymapBlock ? keymapBlock.nameStart : root.end - 1;

  if (behaviorsBlock) {
    edits.push({
      start: behaviorsBlock.nameStart,
      end: behaviorsBlock.end + (source[behaviorsBlock.end] === ";" ? 1 : 0),
      text: behaviorsText,
    });
  }
  if (combosBlock) {
    edits.push({
      start: combosBlock.nameStart,
      end: combosBlock.end + (source[combosBlock.end] === ";" ? 1 : 0),
      text: combosText,
    });
  }
  const missing: string[] = [];
  if (!behaviorsBlock) missing.push(behaviorsText);
  if (!combosBlock) missing.push(combosText);
  if (missing.length > 0) {
    edits.push({
      start: insertBefore,
      end: insertBefore,
      text: `${missing.join("\n\n")}\n\n${BLOCK_INDENT}`,
    });
  }

  edits.sort((a, b) => b.start - a.start);
  let result = source;
  for (const edit of edits) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

export type ValidationErrorCode =
  | "invalid-name"
  | "duplicate-name"
  | "empty-steps"
  | "invalid-keycode"
  | "too-few-positions"
  | "invalid-position"
  | "invalid-number";

export interface ValidationError {
  /** Definition name the error belongs to ("" when not applicable). */
  name: string;
  code: ValidationErrorCode;
}

const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A keycode token such as `A`, `N1`, `LS(A)` or `LS(LC(A))`. */
export function isValidKeycodeToken(token: string): boolean {
  if (/^[A-Za-z0-9_]+$/.test(token)) return true;
  const wrapped = /^[A-Za-z0-9_]+\((.+)\)$/.exec(token);
  if (!wrapped) return false;
  return isValidKeycodeToken(wrapped[1]);
}

function isValidOptionalMs(value: number | null): boolean {
  return value === null || (Number.isInteger(value) && value >= 0);
}

export function validateDefinitions(
  behaviors: BehaviorDefinition[],
  combos: ComboDefinition[],
  positionCount: number,
): ValidationError[] {
  const errors: ValidationError[] = [];
  const seen = new Set<string>();
  const checkName = (name: string) => {
    if (!NAME_PATTERN.test(name)) {
      errors.push({ name, code: "invalid-name" });
    }
    if (seen.has(name)) {
      errors.push({ name, code: "duplicate-name" });
    }
    seen.add(name);
  };

  for (const def of behaviors) {
    checkName(def.name);
    if (def.kind === "macro") {
      if (def.steps.length === 0) {
        errors.push({ name: def.name, code: "empty-steps" });
      }
      for (const step of def.steps) {
        if (!isValidKeycodeToken(step)) {
          errors.push({ name: def.name, code: "invalid-keycode" });
        }
      }
      if (!isValidOptionalMs(def.waitMs) || !isValidOptionalMs(def.tapMs)) {
        errors.push({ name: def.name, code: "invalid-number" });
      }
    } else if (def.kind === "tapdance") {
      if (def.bindings.length === 0) {
        errors.push({ name: def.name, code: "empty-steps" });
      }
      for (const token of def.bindings) {
        if (!isValidKeycodeToken(token)) {
          errors.push({ name: def.name, code: "invalid-keycode" });
        }
      }
      if (!isValidOptionalMs(def.tappingTermMs)) {
        errors.push({ name: def.name, code: "invalid-number" });
      }
    }
  }

  for (const combo of combos) {
    checkName(combo.name);
    if (combo.keyPositions.length < 2) {
      errors.push({ name: combo.name, code: "too-few-positions" });
    }
    for (const position of combo.keyPositions) {
      if (
        !Number.isInteger(position) ||
        position < 0 ||
        position >= positionCount
      ) {
        errors.push({ name: combo.name, code: "invalid-position" });
      }
    }
    if (!isValidKeycodeToken(combo.binding)) {
      errors.push({ name: combo.name, code: "invalid-keycode" });
    }
    if (!isValidOptionalMs(combo.timeoutMs)) {
      errors.push({ name: combo.name, code: "invalid-number" });
    }
  }

  return errors;
}
