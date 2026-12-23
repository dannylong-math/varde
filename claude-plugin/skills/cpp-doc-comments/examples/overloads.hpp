#pragma once
#include <string>
#include <string_view>

namespace examples {

/// Reads a whole number.
///
/// Accepts an optional sign and decimal digits, without spaces.
///
/// @param text What to read.
/// @return The number.
/// @throws std::invalid_argument when `text` is not a number.
int read_number(std::string_view text);

/// Reads a whole number, or gives another one if that is not possible.
///
/// @param text What to read, as in @ref read_number(std::string_view).
/// @param fallback Result when `text` is not a number.
/// @return The number, or `fallback`.
int read_number(std::string_view text, int fallback) noexcept;

/// @copydoc read_number(std::string_view)
int read_number(const std::string& text);

} // namespace examples
