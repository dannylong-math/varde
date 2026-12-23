#pragma once
namespace f {

/// Two numbers.
struct Pair {
  /// The first.
  int first;
  /// The second.
  int second;
};

auto [one, two] = Pair{1, 2};

} // namespace f
