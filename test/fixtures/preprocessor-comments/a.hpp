#pragma once

namespace f {

/// Before an include.
#include "b.hpp"
int a;

/// Before a choice.
#ifdef NOPE
/// Never seen.
int hidden;
#else
int chosen;
#endif

/// A macro.
#define F_SIZE 4
int after_macro;

/// A checked macro.
///
/// @param x Something.
#ifdef NDEBUG
#define F_CHECK(x) 0
#else
#define F_CHECK(x) x
#endif

#define F_FLAG 1 ///< After a macro.

#define F_BARE 2

} // namespace f
