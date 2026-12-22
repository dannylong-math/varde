#pragma once
/// @defgroup limits Limits
/// @defgroup kinds Kinds

/// Largest.
/// @ingroup limits
#define F_MAX 9
/// Largest of two.
/// @param a One.
/// @param b Other.
#define F_MAX2(a, b) a
#define F_OTHER

namespace f {

/// In two topics.
/// @ingroup limits
/// @ingroup kinds
constexpr int most = 9;
/// @ingroup kinds
enum class Kind { a };
/// @ingroup kinds
struct Type {
  enum Inner { x };
  using Alias = int;
  static int count;
  friend bool operator==(Type, Type);
};
int Type::count = 0;
template <class T> struct Box {
  Box(T);
};
Box(int) -> Box<long>;
template <class T> constexpr T pi = T(3);
template <> constexpr int pi<int> = 3;

} // namespace f
