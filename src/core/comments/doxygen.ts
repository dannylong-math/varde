/**
 * Doxygen's other commands (https://www.doxygen.nl/manual/commands.html), which varde does not support: SPEC.md
 * section 7.6. Someone who uses one has made no typing mistake.
 */
export const UNSUPPORTED: ReadonlySet<string> = new Set([
  "addindex", "bug", "callergraph", "callgraph", "category", "class",
  "collaborationgraph", "concept", "cond", "copyright", "def", "dir", "directorygraph", "docbookinclude",
  "dontinclude", "doxyconfig", "else", "elseif", "emoji", "endcond", "enddocbookonly", "enddot", "endhtmlonly", "endif",
  "endinternal", "endlatexonly", "endlink", "endmanonly", "endmermaid", "endmsc", "endparblock", "endrtfonly", "endsecreflist", "enduml",
  "endxmlonly", "enum", "example", "extends", "fileinfo", "fn", "groupgraph", "headerfile", "hidecallergraph", "hidecallgraph",
  "hidecollaborationgraph", "hidedirectorygraph", "hideenumvalues", "hidegroupgraph", "hideincludedbygraph", "hideincludegraph", "hideinheritancegraph",
  "hideinitializer", "hideinlinesource", "hiderefby", "hiderefs", "htmlinclude", "idlexcept", "if", "ifnot", "iline",
  "implements", "important", "include", "includedoc", "includedbygraph", "includegraph", "includelineno", "inheritancegraph", "interface", "latexinclude",
  "line", "lineinfo", "link", "mainpage", "maninclude", "memberof", "module",
  "nosubgrouping", "noop", "overload", "package", "page", "paragraph", "parblock", "private", "privatesection", "property", "protected",
  "protectedsection", "protocol", "public", "publicsection", "pure", "qualifier", "raisewarning", "refitem", "rtfinclude",
  "secreflist", "section", "showdate", "showenumvalues", "showinitializer", "showinlinesource", "showrefby", "showrefs", "skip", "skipline",
  "snippetdoc", "snippetlineno", "static", "struct", "subpage", "subparagraph", "subsection", "subsubparagraph", "subsubsection", "tableofcontents",
  "test", "tooltip", "typedef", "union", "until", "var", "verbinclude", "vhdlflow", "weakgroup", "xmlinclude", "xrefitem",
]);

/**
 * What readers don't get to see: text for other formats, and diagrams in languages of their own. `end` is the command
 * after it; null if it is only one line.
 */
export const LEFT_OUT: ReadonlyMap<string, { end: string | null; suggestion: string }> = new Map<string, { end: string | null; suggestion: string }>([
  ...["htmlonly", "latexonly", "manonly", "rtfonly", "xmlonly", "docbookonly"].map((name) =>
    [name, { end: `end${name}`, suggestion: "Say it in Markdown if readers need it" }] as const),
  ...[["dot", "enddot"], ["msc", "endmsc"], ["mermaid", "endmermaid"], ["startuml", "enduml"]].map(([name = "", end = ""]) =>
    [name, { end, suggestion: "Make a picture of the diagram, and show it with @image" }] as const),
  ...["dotfile", "mscfile", "diafile", "plantumlfile", "mermaidfile"].map((name) =>
    [name, { end: null, suggestion: "Make a picture of the diagram, and show it with @image" }] as const),
]);

/** What does the same in Markdown or with a command that is supported. */
const INSTEAD = new Map<string, string>([
  ...["section", "subsection", "subsubsection", "paragraph"].map((name) => [name, "a Markdown heading, such as ## Title"] as const),
  ["link", "@ref"],
  ["weakgroup", "@addtogroup"],
  ["bug", "@note or @warning"],
  ...["include", "dontinclude", "snippetlineno"].map((name) => [name, "@snippet, for a part of a file"] as const),
]);

/** What to do about a command that is not supported. */
export function adviseUnsupported(name: string): string {
  const instead = INSTEAD.get(name);
  return `${instead === undefined ? "Say it in another way" : `Write ${instead}`}, or put the command in backticks if it is only text`;
}
