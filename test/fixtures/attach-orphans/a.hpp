#pragma once
namespace f {

/// Before a check.
static_assert(true);
int a;

/// Before a using directive.
using namespace f;
int b;

struct Other;
struct A { ///< After the brace.
  int x;
  /// Before a friend class.
  friend struct Other;
  int y;
  /// At the end of A.
};
int c;

void go() {
  /// In a body.
  int local = 0; ///< Also in a body.
}

template <class T> struct Box {};
/// Before an instantiation.
template struct Box<int>;

/// Last.
} // namespace f
int outside;
