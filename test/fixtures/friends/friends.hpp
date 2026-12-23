#pragma once
namespace f {
struct Known {};
int declared_before(Known);
class A {
  friend class Later;
  friend Known;
  friend int declared_before(Known);
  friend void hidden(A a) { a.x = 1; }
  template <class T> friend void hidden_template(T t, A a);
  friend bool operator==(const A&, const A&) = default;
  template <class T> friend struct Peer;
  int x;
};
}  // namespace f
