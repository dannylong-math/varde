#pragma once
namespace f {
using Small = unsigned char;
enum Plain { first, second = first + 2, third, };
enum class Scoped : Small {
  a = 1,  // one
  b = a
};
enum struct Opaque : short;
enum { loose };
enum : int { typed = second };
struct S {
  enum Kind { x } kind;
};
using enum Scoped;
}  // namespace f
