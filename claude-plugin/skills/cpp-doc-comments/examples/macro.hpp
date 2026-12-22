#pragma once

/// Stops the program when a condition is false, also in release builds.
///
/// A macro, so that the message contains the condition as written.
///
/// @param condition Expression that is converted to `bool`. Evaluated once.
#define EXAMPLES_REQUIRE(condition) ((condition) ? void(0) : __builtin_trap())
