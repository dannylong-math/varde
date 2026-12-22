#pragma once
namespace f {

/// Something with a size.
/// @tparam T The type.
template <class T>
concept Sized = requires(T t) {
  /// Has `size()`, see `Other`.
  t.size();
  // Ordinary.
  { t.empty() }; ///< Can be empty.
  typename T::value_type;
};

template <class T>
/// After the header.
concept Other = Sized<T> && requires {
  typename T::type;
  /// About nothing.
};

/// Needs `Sized`.
/// @copydoc Sized
template <Sized T>
void use(T t);

} // namespace f
