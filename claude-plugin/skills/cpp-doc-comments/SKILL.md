---
name: cpp-doc-comments
description: This skill should be used when writing, correcting or reviewing C++ documentation comments, or links from guides to C++ symbols, in a project with a varde.config.mjs. Triggers include "document this header", "document this function", "document this class", "add Doxygen comments", "add units to the comments", "make a function family", "fix the varde warnings" and "link to this class in the guide". Not for C++ projects without varde.
---

# C++ documentation comments for varde

varde turns the comments in C++ headers into the API pages of a website. It reads Doxygen's syntax and Markdown,
and it is stricter than Doxygen: `varde lint` reports what it doesn't understand.

## Three limits

1. **Change only documentation comments.** Leave every token of code, every preprocessor line and every ordinary comment
   (`// NOLINT`, `// TODO`) as it is. Don't reformat or reorder. Report mistakes in the code, but don't correct them.
2. **Don't guess units or physical meaning.** Write a unit only when something in the project says it: another comment,
   a test, a paper that the code cites. Deriving one is fine when each step stands in the project, for example from `b = R * T_c / (8 * P_c)` when the units of
   all but `P_c` are written down. Mention the derivation in the answer. A comment on a similar class counts only
   when the code uses the quantity in the same way; mention that too. A usual symbol such as `T` or `p` is not enough, and neither is "it must be SI".
3. **Ask when the code doesn't make it clear.** If only the unit is unclear, describe the rest without a unit. If the meaning is unclear, a remaining
   `param-missing` is better than an invented description. Collect the questions, and ask them together. Without a possibility to
   ask, write what is certain, leave the rest out, and list the open questions in the answer, each with its place. Don't put questions or
   "TODO" in the comments, because those are published.

The same goes for thrown exceptions, ownership, thread safety and valid ranges: write what the implementation shows.

## Steps

1. Read `varde.config.mjs`. It says what is shown. Protected and private members are, unless it has `include: { protected: false }` or `private: false`.
   The namespaces `detail` and `impl` are not, unless `include.internalNamespaces` names others. `families` can turn families off, and
   `units.extraSymbols` and `math.macros` add to what is known.
2. Read the whole header, and what is needed to understand it: the implementation, callers, tests, and comments
   next to it. Take over the terms, the notation, the line length and the comment style (`///` or `/** */`, `@` or `\`) of the project's headers. If no header has
   documentation, use `///` and `@`, whatever a `.dox` file does.
3. Look for groups that exist already: search for `defgroup` and `addtogroup`, also in `.dox` files. Add `@ingroup` when similar symbols are in a group,
   or when its description clearly fits. Propose new groups instead of adding them unasked.
4. Write the comments. The files in `examples/` show one good comment for each kind of symbol.
5. Run the linter in the folder with `varde.config.mjs`: `npx --no -- varde lint <header>`, with the path from there, such as `../include/a.hpp`. "is not among the `headers`"
   means that it did not check the file. Correct the comments until only problems are left that comments can't solve, or that need
   an answer; report those. After a change with the tools Edit or Write, the hook of this plugin runs the linter too, but not after a change
   through the shell.
6. Go through the declarations one by one. **No problems does not mean complete:** by default the linter is silent about symbols without any comment, and always about
   missing `@tparam`s, parameters of macros and results of type `auto`.
7. Compare with `git diff`: only documentation comments may differ.
8. Report the open questions, and anything in the code that looks wrong.

## What a comment looks like

```cpp
/// Pressure \f$p = c R T\f$ of an ideal gas.
///
/// Valid at low density only, because molecules don't interact in this model.
///
/// @tparam Number Floating-point type of the calculation.
/// @param c Molar concentration [mol/m^3].
/// @param T Temperature [K].
/// @param[out] dp_dT Derivative by `T`, at constant `c` [Pa/K].
/// @return Pressure [Pa].
/// @pre `T` is positive.
template <class Number> Number ideal_pressure(Number c, Number T, Number& dp_dT);
```

- The first paragraph is the brief description: one sentence that says what the reader gets, not that it is a function. Leave out what the
  name and the signature say already. More goes in paragraphs after a blank `///` line.
- Describe every parameter and every result other than `void`. Start with a capital, and don't repeat the type.
- One `@tparam` for each template parameter whose meaning isn't obvious.
- One `@pre` for each condition that the caller must ensure: those that the code asserts, and those without which the implementation plainly fails, such as dividing by zero.
  A check that release builds leave out is a `@pre`, not a `@throws`. `@post` and `@invariant` work likewise. `@throws` names the type first.
- Give an overload its own comment. `@copydoc name(int, double)`, with the types of the parameters, avoids repeating a long one.
- Private members are shown too, unless the config has `include: { private: false }`. Describe them then as well, because the linter never asks for it. Leave ordinary comments next to them as they are, and propose turning them into documentation if that would help.
- For a member that says enough with one line, use `///<` after it.

## Units

Write the unit in square brackets **as the very last thing** of the description of a parameter or result. For a variable or data member, that is the end of the
*first paragraph*. Only a full stop may follow.

| Write | Not | Because |
| --- | --- | --- |
| `Mole fractions, held constant [-].` | `Mole fractions [-]. Held constant.` | Only a bracket at the very end is a unit |
| `[J/(mol K)]` | `[J/mol K]`, `[J/molK]` | Only one `/`; brackets around several units below it |
| `[m^3]`, `[K^-1]`, `[1/K]` | `[m3]`, `[per K]` | Powers have a `^` |
| `[-]` | `[]`, `[none]` | Stands for a number without a unit |
| `` in `[0, 1]` `` | `[0, 1]` | An interval is not a unit; backticks show that |

The linter reports few of these mistakes, so read each bracket again: it is silent about a unit in the middle, and about words that it doesn't know, such as `[m3]`, `[per K]`, `[none]` or `[ppm]`.

Units count for parameters, results, and variables or data members. In the text of a function and at `@retval` they are only text,
so put them at `@return`. Quantities with a unit that the caller chooses have none.

## Formulas

Write `\f$ ... \f$` in a sentence, and `\f[ ... \f]` on lines of their own; for an environment, `\f{align*}{ ... \f}`, which is
`align` without numbers for the equations. Here, always use the backslash. KaTeX renders
them, so use only commands that KaTeX knows. Give a formula only when the code computes it, or when it follows from what the code
computes and readers need it to understand the parameters. Check such a derivation, and mention it in the answer. Use the symbols of the code or say which is which. `$ ... $` is a formula only when `comments.dollars` is set in `varde.config.mjs`.

## Functions that belong together

By default each function name has its own page. A *family* puts several names on one page, such as a property and its
derivatives. Choose the marker by where the functions stand:

| The functions | Marker |
| --- | --- |
| stand next to each other | an `@name` block around them |
| are scattered over the header, or over several | a sub-group: `@defgroup` with `@ingroup` of another group, then `@ingroup` at each function |
| are members of a class | an `@name` block, which gives a section on the page of the class |

```cpp
/// @name Pressure
/// Pressure and its partial derivatives.
/// @{

/// Pressure.
/// @param T Temperature [K].
/// @return Pressure [Pa].
double pressure(double T);

/// Temperature derivative of pressure.
/// @param T Temperature [K].
/// @return Derivative [Pa/K].
double pressure_dT(double T);

/// @}
```

Leave a blank line after `@{`. Don't put a function in an `@name` block *and* in a sub-group that is a family; `@ingroup` of an ordinary topic is fine there. Mark either all overloads or none. A family is a choice for the
readers of the website, so propose new ones instead of adding them unasked.

## Links

- `@ref some::Name` and `@see some::Name` must lead somewhere. `@see` can also have a web address. Names in backticks, and names with `::` or `()` in the text, become links when they match.
- Names of the function's own parameters go in backticks too: `` `T` ``. Those are never links.

## More

- **`references/commands.md`**: all commands, what ends them, and traps such as `@code` after `@return`. Read it before using a command that is not shown above.
- **`references/site.md`**: groups, tested example code with `@snippet`, and `cpp:` links in guides.
- **`references/lint-rules.md`**: what each rule of the linter means, and how to resolve it.
- **`examples/`**: `function.hpp`, `overloads.hpp`, `class.hpp`, `class-template.hpp`, `concept.hpp`, `enum.hpp`,
  `variable.hpp`, `alias.hpp`, `macro.hpp`, `name-family.hpp`, `group-family.hpp` and `file.hpp`. `use.cpp` is the example file for `@snippet`.
