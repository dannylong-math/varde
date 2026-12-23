# Lint rules

`npx --no -- varde lint` checks everything, and `npx --no -- varde lint a.hpp b.hpp` reports only what is in those files. `--json` gives the same as data.

| Rule | Resolve it by |
| --- | --- |
| `unresolved-link` | Writing the full name, or one overload as `f(int)`. For something without a page, use backticks instead of `@ref`. For a group, correct the id. For `@cite`, correct the key |
| `param-mismatch` | Correcting the name after `@param` or `@tparam`, or removing a second description |
| `param-missing` | Describing the parameters and the result. If the meaning is unclear, ask; don't fill in the name again |
| `family-first-member` | A blank line after the line with `@{` |
| `group-unbalanced` | Adding the missing `@}` or `@{`, in the same scope |
| `family-conflict` | Keeping one of the two *family* markers, and marking all overloads. An `@ingroup` of an ordinary topic is not a conflict |
| `unit-suspect` | Writing the unit as in `[J/(mol K)]`, or putting text that is no unit in backticks. For a real unit that varde doesn't know, propose `units.extraSymbols` in the config |
| `math-invalid` | Correcting the formula. Own commands belong in the option `math.macros` |
| `unknown-command` | Correcting the name. If varde does not support a command of Doxygen, saying it with one that is supported, or in Markdown. For a plain `@`, write `@@` |
| `malformed-command` | Adding what is missing, such as a name, `@endcode` or the end of an HTML tag. What is no HTML belongs in backticks |
| `orphan-comment` | Moving the comment to its declaration. Add `@file` if it is about the file. If it documents nothing, ask before removing it or making it an ordinary comment |
| `undocumented` | Writing a comment. Only when the project has turned this rule on |
| `missing-snippet` | Correcting the file or the region after `@snippet`, or proposing its folder for the option `examples` |
| `missing-image` | Correcting the file after `@image html`, or proposing its folder for the option `comments.images` |
| `left-out` | Usually nothing: this is not shown to readers, and the warning may stay. If they need it, say it in Markdown, or make a picture of the diagram |
| `skipped-code` | Nothing in the comments: tell the user which condition the message names. If it is a macro of the project, `compile.defines` in the config may lack it |
| `clang-error` | Nothing in the comments: the code or the `compile` options are wrong. Tell the user |
| `unhandled-declaration` | Mentioning the inherited member in the comment of the class, if readers need it. A comment before the using declaration itself is not shown. This warning may stay. An *error* about another kind of declaration is a gap in varde: tell the user |
| `invariant` | Nothing: this is a mistake in varde. Tell the user |

Don't remove correct information to silence a rule, and don't turn rules off in the config unasked.
