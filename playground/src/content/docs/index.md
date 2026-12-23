---
title: Orchard
description: The demo site of varde.
---

Orchard is a small C++ library that exists only to try out varde. Its header is
`include/orchard/tree.hpp`, and varde makes [the API reference](./api/) from it.

The guide [Estimate a harvest](harvest/) shows what pages like this one can do with the C++ headers.

## Example

```cpp
#include <orchard/tree.hpp>

const orchard::Tree<double> tree{3.2};
const double mass = orchard::fruit_mass(tree, 0.15);
```
