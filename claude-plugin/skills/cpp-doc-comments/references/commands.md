# Commands

A command starts with `@` or `\`, except formulas, which are best written with `\`. varde knows only the commands below.
Anything else is shown as written and reported as `unknown-command`, also Doxygen's other names for them: write
`@return`, `@throws` and `@see`, not `@returns`, `@exception` and `@sa`. `@@` gives a plain `@`.

Comments are `///`, `//!`, `/** */` or `/*! */` before a declaration, or `///<` and `/**< */` after it. Ordinary comments such as
`// NOLINT` may stand in between.

| Command | Use |
| --- | --- |
| `@brief text` | Optional: the first paragraph is the brief description anyway |
| `@details text` | Optional: later paragraphs are the details anyway |
| `@param name text` | Also `@param[in]`, `@param[out]`, `@param[in,out]`, and `@param a, b text` for two at once |
| `@tparam name text` | A template parameter |
| `@return text` | The result |
| `@retval value text` | One particular result, such as an error code. Without unit |
| `\f$ \f$`, `\f[ \f]`, `\f{align*}{ \f}` | Formulas: in a sentence, on their own, and in a LaTeX environment |
| `@throws Type text` | One for each type |
| `@pre`, `@post`, `@invariant` | Conditions, one for each |
| `@note`, `@warning`, `@attention`, `@remark` | Boxes that stand out, so use few |
| `@deprecated`, `@since`, `@todo` | As the names say. `@todo` is published |
| `@see name` | A name must lead to a symbol, as with `@ref`. A web address is a link, and several words are only text |
| `@par Title` | A paragraph with a title; the text starts on the next line |
| `@ref name "text"` | A link that must exist: to a page, section or anchor, else a group, else a symbol |
| `@anchor name` | A place that `@ref` can lead to |
| `@c word`, `@p word` | Code; backticks do the same for more than one word |
| `@code`, `@endcode` | A block of code. `@code{.py}` for another language |
| `@verbatim`, `@endverbatim` | Text without any formatting |
| `@snippet file tag` | Tested code from an example file: see `site.md` |
| `@copydoc name`, `@copybrief name`, `@copydetails name` | Text of another symbol. An own `@param` wins from a copied one. Give the types when the name has overloads: `@copydoc f(int)` |
| `@internal` | Hides the rest of the comment, and the symbol too when nothing comes before it |
| `@defgroup`, `@addtogroup`, `@ingroup`, `@name`, `@{`, `@}` | Groups and families: see `site.md` |
| `@page id Title` | A page of its own, also for text that is about no declaration. A second `@page id` adds to it. In a `.dox` file, or anywhere in a header |
| `@mainpage Title` | Text for the first page of the API |
| `@subpage id` | A link that also lists the page below this one |
| `@section id Title`, `@subsection`, `@subsubsection`, `@paragraph` | Headings that `@ref` can lead to. Without need for a link, write `## Title` |
| `@file`, `@namespace name` | What the comment is about, when it is not the next declaration |

A comment before `using Base::x;` in a class is shown there. Without one, the page shows the brief description of the member.

Markdown gives the rest: lists, tables, emphasis, links and fenced code.

## What ends a command

The text of `@param`, `@return`, `@pre` and the like goes on until a blank line or the next such command. What comes after a
blank line belongs to the description of the symbol. So write longer explanations before the parameters.

**Trap:** code directly after `@return` or `@param` becomes part of that text. Leave a blank line in front of it, or put it before the parameters:

```cpp
/// Rounds down to a multiple of a step.
///
/// @code
/// round_down(17, 5); // 15
/// @endcode
///
/// @param value Any number.
/// @param step Size of the steps.
/// @return The largest multiple of `step` that is not above `value`.
/// @pre `step` is positive.
int round_down(int value, int step);
```

**Trap:** the comment at the top of a header is about the file only when it contains `@file`, or when an `#include` or another documentation comment comes before the first declaration. Otherwise it goes to
that declaration, often the namespace. `@file` is always clear.

**Trap:** `<T>` in text is HTML to Markdown. Put types in backticks: `` `std::vector<T>` ``.

## Next to parameters

This also works, and is no change to the code only if the parameters are on lines of their own already:

```cpp
/// Volume of a box.
/// @return Volume [m^3].
double volume(
  double width,  ///< Width [m].
  double height, ///< Height [m].
  double depth   ///< Depth [m].
);
```

## Units

A unit is `-`, or units with powers and at most one `/`: `[m s^-1]`, `[J/(mol K)]`, `[kg/m^3]`, `[Pa^(1/2)]`, `[1/K]`. Known are
the SI units with their prefixes, and usual others such as `bar`, `atm`, `L`, `min`, `h`, `eV`, `cal`, `°C`, `degC`, `deg` and `%`. If the project uses another one,
such as `ppm`, it belongs in `units.extraSymbols` in `varde.config.mjs`. That is a change of the settings, so ask first.
