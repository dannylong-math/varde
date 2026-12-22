/**
 * Doxygen's other commands (https://www.doxygen.nl/manual/commands.html), which varde does not support: SPEC.md
 * section 7.6. Someone who uses one has made no typing mistake.
 */
export const UNSUPPORTED: ReadonlySet<string> = new Set([
  "a", "addindex", "arg", "author", "authors", "b", "bug", "callergraph", "callgraph", "category", "cite", "class",
  "collaborationgraph", "concept", "cond", "copyright", "date", "def", "diafile", "dir", "directorygraph", "docbookinclude", "docbookonly",
  "dontinclude", "dot", "dotfile", "doxyconfig", "e", "else", "elseif", "em", "emoji", "endcond", "enddocbookonly", "enddot", "endhtmlonly", "endif",
  "endinternal", "endlatexonly", "endlink", "endmanonly", "endmermaid", "endmsc", "endparblock", "endrtfonly", "endsecreflist", "enduml",
  "endxmlonly", "enum", "example", "extends", "fileinfo", "fn", "groupgraph", "headerfile", "hidecallergraph", "hidecallgraph",
  "hidecollaborationgraph", "hidedirectorygraph", "hideenumvalues", "hidegroupgraph", "hideincludedbygraph", "hideincludegraph", "hideinheritancegraph",
  "hideinitializer", "hideinlinesource", "hiderefby", "hiderefs", "htmlinclude", "htmlonly", "idlexcept", "if", "ifnot", "iline", "image",
  "implements", "important", "include", "includedoc", "includedbygraph", "includegraph", "includelineno", "inheritancegraph", "interface", "latexinclude",
  "latexonly", "li", "line", "lineinfo", "link", "mainpage", "maninclude", "manonly", "memberof", "mermaid", "mermaidfile", "msc", "mscfile", "module", "n", "namespace",
  "nosubgrouping", "noop", "overload", "package", "page", "paragraph", "parblock", "plantumlfile", "private", "privatesection", "property", "protected",
  "protectedsection", "protocol", "public", "publicsection", "pure", "qualifier", "raisewarning", "refitem", "related", "relatedalso", "relates", "relatesalso", "rtfinclude",
  "rtfonly", "secreflist", "section", "showdate", "showenumvalues", "showinitializer", "showinlinesource", "showrefby", "showrefs", "skip", "skipline",
  "snippetdoc", "snippetlineno", "startuml", "static", "struct", "subpage", "subparagraph", "subsection", "subsubparagraph", "subsubsection", "tableofcontents",
  "test", "tooltip", "typedef", "union", "until", "var", "verbinclude", "version", "vhdlflow", "weakgroup", "xmlinclude", "xmlonly", "xrefitem",
]);

/** What does the same in Markdown or with a command that is supported. */
const INSTEAD = new Map<string, string>([
  ...["a", "e", "em"].map((name) => [name, "*word*"] as const),
  ["b", "**word**"],
  ...["li", "arg"].map((name) => [name, "a Markdown list, with - before each item"] as const),
  ...["section", "subsection", "subsubsection", "paragraph"].map((name) => [name, "a Markdown heading, such as ## Title"] as const),
  ["image", "![what it shows](/address)"],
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
