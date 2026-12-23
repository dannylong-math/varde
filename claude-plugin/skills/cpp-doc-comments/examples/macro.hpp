#pragma once

/// Stops the program when a condition is false, also in release builds.
///
/// It prints nothing. In a debugger, the program stops at the line with the macro.
///
/// @param condition Expression that is converted to `bool`. Evaluated once.
#define EXAMPLES_REQUIRE(condition) ((condition) ? void(0) : __builtin_trap())
