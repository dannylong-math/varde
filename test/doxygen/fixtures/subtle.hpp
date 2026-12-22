#pragma once
// What is easily lost between Doxygen's XML and the form for comparing.

/** @defgroup vectors Vector<T> of `x`
 *  Text. */

namespace lib {

/// &alpha;
void only_a_character();

/// Matrix \f$\begin{pmatrix} a \end{pmatrix}\f$.
void inline_environment();

/// Text.
/// @param y Second.
/// @param x First.
/// @pre Before.
/// @note Noted.
void order(int x, int y = 1 + 2);

void inside(int x, ///< Inside the parentheses.
            int y);

template <class T> concept Two = requires(T t) {
  t.nothing();
  /// Has a size.
  { t.size() } -> std::same_as<int>;
  /// Has a type.
  typename T::type;
  t.other();
};

struct Holder {
  template <class T> friend void overloaded(T value);

  /// @name Friends
  /// @{

  /// A friend.
  friend void only_friend(Holder& h);
  /// @}
};
template <Two T> void overloaded(T value);

/// @name Utility
/// @{

/// One.
void one();
/// @}

} // namespace lib

namespace other {

/// @name Utility
/// @{

/// Two.
void two();
/// @}

} // namespace other
