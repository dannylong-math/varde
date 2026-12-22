#pragma once
namespace f {

struct A {
  A& operator+=(int);
  int operator()(int) const;
  int operator[](int);
  bool operator==(const A&) const;
  explicit operator bool() const;
  operator const char*() const;
};
A operator+(A, A);
A operator-(A);
A operator-(A, A);
bool operator<(A, A);
bool operator<<(A, int);
int operator""_km(unsigned long long);

/// See `operator<`, @ref operator-(A) and `A::operator()`.
template <class T> struct Box {};
template <class T> struct Box<T*> {};
template <> struct Box<const int&> {};
template <class T> struct Box<T[3]> {};

} // namespace f
