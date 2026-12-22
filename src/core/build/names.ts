/** Readable names for URLs and anchors: SPEC.md section 7.4. */

/** Maps, as a type may be called `toString`, which every plain object has. */
const OPERATORS: ReadonlyMap<string, string> = new Map(Object.entries({
  "+": "plus", "-": "minus", "*": "star", "/": "slash", "%": "percent", "^": "caret", "&": "and", "|": "or", "~": "tilde",
  "!": "not", "=": "assign", "<": "lt", ">": "gt", "+=": "plus-assign", "-=": "minus-assign", "*=": "star-assign",
  "/=": "slash-assign", "%=": "percent-assign", "^=": "caret-assign", "&=": "and-assign", "|=": "or-assign",
  "<<": "shl", ">>": "shr", "<<=": "shl-assign", ">>=": "shr-assign", "==": "eq", "!=": "ne", "<=": "le", ">=": "ge",
  "<=>": "spaceship", "&&": "and-and", "||": "or-or", "++": "plus-plus", "--": "minus-minus", ",": "comma",
  "->*": "arrow-star", "->": "arrow", "()": "call", "[]": "index",
}));

/** Whatever is written in types, such as `T*` in `Box<T*>`. */
const SIGNS: Readonly<Record<string, string>> = {
  "*": "ptr", "&": "ref", "&&": "rref", "...": "pack", "-": "minus", "+": "plus", "!": "not", "~": "not", "<<": "shl", ">=": "ge",
  "<=": "le", "==": "eq", "!=": "ne", "||": "or",
};

/** The name of a symbol, such as `Box<T*>`, `operator==` or `~Box`, as a part of a URL. Upper case stays. */
export function slugOfName(name: string, args = ""): string {
  const [, operator] = /^operator(?!\w)\s*(.*)$/s.exec(name) ?? [];
  const literal = operator === undefined ? null : /^""\s*(\w+)$/.exec(operator);
  let slug: string;
  if (literal) slug = `operator-literal-${literal[1] as string}`;
  else if (operator !== undefined) {
    const known = OPERATORS.get(operator.replace(/\s/g, ""));
    slug = `operator-${known ?? slugOfType(operator)}`;
  } else if (name.startsWith("~")) slug = `${name.slice(1)}-destructor`;
  else slug = slugOfType(name);
  return args === "" ? slug : `${slug}-${slugOfType(args)}`;
}

const slugOfType = (type: string): string => {
  const words = type.replace(/&&|\.\.\.|<<|[<>=!]=|\|\||[*&\-+!~]/g, (sign) => ` ${SIGNS[sign] as string} `);
  return join(words.match(/[\p{L}\p{N}_]+/gu)) || "x";
};

/** A title such as `Pressure & temperature`, as a part of a URL. */
export const slugOfTitle = (title: string): string => join(title.toLowerCase().match(/[\p{L}\p{N}_]+/gu)) || "untitled";

/** Each part of a path becomes a folder, whose name can have 255 bytes. */
const LONGEST = 80;

function join(words: readonly string[] | null): string {
  const name = (words ?? []).join("-").normalize("NFC");
  return name.length <= LONGEST ? name : `${Array.from(name).slice(0, LONGEST - 30).join("")}-${shortHash(name)}`;
}

/** FNV-1a: a short number that depends only on the text. */
export function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * Hands out names that differ also without regard to case, because macOS and Windows don't tell `Foo` from `foo`.
 * Who comes first gets the plain name. The others get a suffix that depends only on themselves.
 */
export class NameAllocator {
  readonly #used = new Set<string>();
  readonly #keyOf: (name: string) => string;

  /** Anchors are used within one page, where case counts. */
  constructor({ ignoreCase = true } = {}) {
    this.#keyOf = (name) => (ignoreCase ? name.normalize("NFC").toLowerCase().normalize("NFC") : name);
  }

  reserve(name: string): void {
    this.#used.add(this.#keyOf(name));
  }

  /** `kind` is the first suffix to try, as in `pressure-family`. `identity` is what tells two of a kind apart. */
  allocate(name: string, kind: string, identity: string): string {
    const candidates = [name, `${name}-${kind}`, `${name}-${kind}-${shortHash(identity)}`];
    let free = candidates.find((candidate) => !this.#used.has(this.#keyOf(candidate)));
    for (let count = 2; free === undefined; count++) {
      const candidate = `${candidates[2] as string}-${count}`;
      if (!this.#used.has(this.#keyOf(candidate))) free = candidate;
    }
    this.reserve(free);
    return free;
  }
}
