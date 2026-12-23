#pragma once
#include <functional>
#include <vector>

namespace examples {

/// Values by row, then by column.
/// @tparam Number Type of the elements.
template <class Number> using Rows = std::vector<std::vector<Number>>;

/// Called after each step of a solver.
///
/// It gets the number of the step, and returns whether to go on.
using Observer = std::function<bool(int)>;

} // namespace examples
