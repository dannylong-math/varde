#pragma once
#include <compare>
#include <cstddef>
namespace f {
struct A {
  A& operator+=(const A& other);
  bool operator==(const A&) const = default;
  std::strong_ordering operator<=>(const A&) const;
  int operator()(int x, int y) const;
  int operator[](int i);
  A* operator->();
  A& operator++();
  A operator++(int);
  void* operator new(std::size_t size);
  void operator delete[](void* at);
  bool operator !() const;
};
A operator+(const A& a, const A& b);
A operator>>(A a, int by);
bool operator<(A a, A b);
template <class T> bool operator>(T a, A b);
template <> bool operator><int>(int a, A b);
void operator,(A a, int b);
long double operator""_km(long double value);
}  // namespace f
