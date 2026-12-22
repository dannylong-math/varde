# Groups, examples and guides

## Groups

A group is a page with a title, a description and a list of what is in it. Define each group once, in a header or in a `.dox` file that
the option `docs` names:

```cpp
/// @defgroup thermo Thermodynamics
/// Properties of matter in equilibrium.

/// @defgroup thermo-entropy Entropy
/// Entropy and its derivatives.
/// @ingroup thermo

/// Entropy.
/// @param T Temperature [K].
/// @return Molar entropy [J/(mol K)].
/// @ingroup thermo-entropy
double entropy(double T);
```

- With the default options, a group is a family when it is *inside another group*, has no groups of its own, and holds only functions, variables, type aliases
  and macros. Its members are shown in full on one page. `thermo-entropy` above is one. Any other group is a topic page: it lists its functions, classes and concepts, which have
  pages of their own, and shows variables, type aliases, enums and macros in full.
- `@ingroup` in the comment of a declaration is only about that one. In the comment of an `@name` block, it is about all members.
- `@addtogroup id` with `@{` and `@}` puts the declarations between them in a group, but only those in the same scope: not what is inside a namespace or class that starts there.
- A declaration's own `@ingroup` replaces the group of the block around it. Name both to keep both: `@ingroup one two`.
- A misspelt id is reported as `unresolved-link`.

## Example code

Show code that is compiled and tested. Mark a region in an example file with two equal lines, and name the file and the region:

```cpp
/// Doubles a number.
///
/// @snippet use.cpp doubling
///
/// @param x Any number.
/// @return Two times `x`.
int doubled(int x);
```

In `use.cpp`:

```cpp example-file
//! [doubling]
const int four = doubled(2);
//! [doubling]
```

The option `examples` lists the folders to look in, besides the one with the config. varde doesn't compile the file: that is for the tests of the project. Prefer an existing example to a new
one. When only comments may change, propose new regions instead of adding them. For a few lines that nobody needs to test, `@code` is enough.

## Links in guides

In the Markdown pages of the site, not in headers. This needs the plugin `cppLinks()` in `astro.config.mjs`; without it, leave such links out:

```md
See [Peng-Robinson](cpp:fugacity::PengRobinson), or `fugacity::EoS`.
```

- `cpp:` with the full name leads to the symbol. For one overload, add the types: `cpp:f::go(int)`, or `<cpp:f::go(int, double)>` when there is a space. Write `\<` and `\>` for angle brackets inside: `<cpp:f::go(const Box\<T\>&, int)>`.
- A full name in backticks becomes a link by itself. If nothing has that name, it stays as it is, with a warning.
- Don't write addresses such as `/api/...`: they break when the site moves.
- `varde lint` reads headers, not guides. Building the site checks these links.
