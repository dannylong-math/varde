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

- With the default options, a group *inside another group* that holds only functions, variables, type aliases and macros is a family: its members are shown
  in full on one page. `thermo-entropy` above is one. Any other group is a topic page that only lists its members.
- `@ingroup` in the comment of a declaration is only about that one. In the comment of an `@name` block, it is about all members.
- `@addtogroup id` with `@{` and `@}` puts everything between them in a group.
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

The option `examples` lists the folders to look in. varde doesn't compile the file: that is for the tests of the project. Prefer an existing example to a new
one. When only comments may change, propose new regions instead of adding them. For a few lines that nobody needs to test, `@code` is enough.

## Links in guides

In the Markdown pages of the site, not in headers:

```md
See [Peng-Robinson](cpp:fugacity::PengRobinson), or `fugacity::EoS`.
```

- `cpp:` with the full name leads to the symbol. For one overload, add the types: `cpp:f::go(int)`.
- A full name in backticks becomes a link by itself.
- Don't write addresses such as `/api/...`: they break when the site moves.
- `varde lint` reads headers, not guides. Building the site checks these links.
