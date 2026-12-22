#pragma once

#include <concepts>
#include <vector>

/// A small library about fruit trees, for trying out varde.
namespace orchard {

/// @brief A number type for measurements.
template <typename T>
concept Measure = std::floating_point<T>;

/// @brief A fruit tree.
///
/// The number of fruits grows with the square of the height: \f$n = 12 h^2\f$.
///
/// @code{.cpp}
/// const orchard::Tree tree{3.5};
/// const double fruits = tree.fruits();
/// @endcode
///
/// @tparam T Number type.
template <Measure T>
class Tree {
 public:
  /// @brief Plants a tree.
  /// @param height Height [m].
  /// @pre `height > 0`.
  explicit constexpr Tree(T height) : height_{height} {}

  /// @brief Height of the tree.
  /// @return Height [m].
  [[nodiscard]] constexpr T height() const noexcept { return height_; }

  /// @brief Number of fruits.
  /// @return Number of fruits [-].
  [[nodiscard]] constexpr T fruits() const noexcept { return T{12} * height_ * height_; }

 private:
  T height_;  ///< Height [m].
};

/// @name Harvest
/// How much a tree or an orchard yields.
/// @{

/// @brief Mass of the fruit on one tree.
/// @param tree The tree.
/// @param mass Mass of one fruit [kg].
/// @return Total mass [kg].
template <Measure T>
[[nodiscard]] constexpr T fruit_mass(const Tree<T>& tree, T mass) {
  return tree.fruits() * mass;
}

/// @brief Mass of the fruit on all trees.
/// @param trees The trees.
/// @param mass Mass of one fruit [kg].
/// @return Total mass [kg].
template <Measure T>
[[nodiscard]] constexpr T fruit_mass(const std::vector<Tree<T>>& trees, T mass) {
  T total{};
  for (const auto& tree : trees) {
    total += fruit_mass(tree, mass);
  }
  return total;
}

/// @}

}  // namespace orchard
