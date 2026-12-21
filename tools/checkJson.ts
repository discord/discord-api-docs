import fs from "node:fs/promises";
import path from "node:path";

/**
 * Finds ```json and ```jsonc fenced code blocks in the docs and checks that
 * their contents parse. `jsonc` blocks may also contain comments and trailing
 * commas.
 */

const ROOT_DIR = path.join(import.meta.dirname, "..");
const DOCS_DIR = path.join(ROOT_DIR, "developers");
const extensions = [".mdx", ".md"];

const FENCE_OPEN = /^(\s*)(`{3,}|~{3,})\s*(jsonc?)\b.*$/;

interface JsonBlock {
  lang: "json" | "jsonc";
  line: number;
  content: string;
}

function findJsonBlocks(source: string): JsonBlock[] {
  const lines = source.split("\n");
  const blocks: JsonBlock[] = [];

  for (let i = 0; i < lines.length; i++) {
    const open = FENCE_OPEN.exec(lines[i]);
    if (!open) continue;

    const [, indent, fence, lang] = open;
    const fenceChar = fence[0];
    const body: string[] = [];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const trimmed = lines[j].trim();
      if (trimmed.startsWith(fence) && trimmed.split("").every((c) => c === fenceChar)) {
        break;
      }
      // Strip the fence's indentation from each content line.
      body.push(lines[j].startsWith(indent) ? lines[j].slice(indent.length) : lines[j]);
    }

    blocks.push({ lang: lang as JsonBlock["lang"], line: i + 1, content: body.join("\n") });
    i = j;
  }

  return blocks;
}

/** Removes comments and trailing commas, leaving string contents untouched. */
function stripJsonc(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const char = source[i];
    const next = source[i + 1];

    if (char === '"') {
      const start = i++;
      while (i < source.length && source[i] !== '"') {
        i += source[i] === "\\" ? 2 : 1;
      }
      out += source.slice(start, ++i);
    } else if (char === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i++;
    } else if (char === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
    } else if (char === "," && isTrailingComma(source, i + 1)) {
      i++;
    } else {
      out += char;
      i++;
    }
  }
  return out;
}

/** True if only whitespace and comments sit between `start` and a closing `}` or `]`. */
function isTrailingComma(source: string, start: number): boolean {
  let i = start;
  while (i < source.length) {
    if (/\s/.test(source[i])) {
      i++;
    } else if (source.startsWith("//", i)) {
      while (i < source.length && source[i] !== "\n") i++;
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
    } else {
      return source[i] === "}" || source[i] === "]";
    }
  }
  return false;
}

let failures = 0;
let checked = 0;

for (const docsRelativePath of await fs.readdir(DOCS_DIR, { recursive: true })) {
  const filePath = path.join(DOCS_DIR, docsRelativePath);
  if (!extensions.includes(path.extname(filePath))) continue;

  const rootRelPath = path.relative(ROOT_DIR, filePath);
  const source = await fs.readFile(filePath, "utf8");

  for (const block of findJsonBlocks(source)) {
    checked++;
    try {
      JSON.parse(block.lang === "jsonc" ? stripJsonc(block.content) : block.content);
    } catch (error) {
      failures++;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`${rootRelPath}:${block.line} invalid ${block.lang}: ${message}`);
    }
  }
}

if (failures > 0) {
  console.error(`\n${failures} of ${checked} JSON code blocks are invalid.`);
  process.exit(1);
}

console.error(`All ${checked} JSON code blocks are valid.`);
