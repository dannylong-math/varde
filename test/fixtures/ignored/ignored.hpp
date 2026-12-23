#pragma once
#include <cstddef>
namespace f {
struct Base {
  Base(int);
  void go();
  void hidden();
};
struct Derived : Base {
  using Base::Base;
  using Base::go;
 private:
  using Base::hidden;
};
;
static_assert(sizeof(Base) == 1);
asm("");
namespace alias = f;
using namespace alias;
using std::size_t;
// libclang doesn't show what a type alias refers to that comes from a using declaration, so it has no link.
alias::Base* last(size_t count);
}  // namespace f
