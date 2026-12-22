#pragma once
namespace f {

/// Misspelt.
/// @param nmae Its name.
/// @param size, count Two at once.
void typo(int name, int size, int count);

/// Wrong template parameter.
/// @tparam U A type.
/// @return Something.
template <class T> T make();

/// No result.
/// @param a A number.
int result(int a);
/// Status.
/// @retval 0 Fine.
int status();
/// Nothing to say about `auto`.
auto unknown();
/// Variable.
/// @param rest More.
/// @param ... Even more.
void variadic(int rest, ...);
/// Pack.
/// @param args All.
template <class... Args> void pack(Args... args);

struct A {
  /// Default.
  A& operator=(const A& other) = default;
  /// Makes it.
  explicit A(int size);
};

/// Calls back.
/// @param x The number.
using Callback = void (*)(int x);

/// @param nobody Wrong.
#define F_CALL(x) x

} // namespace f
