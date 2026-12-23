#pragma once
namespace f {

template <class T> concept Small = sizeof(T) < 4;
template <class T> concept Big = sizeof(T) > 8;

void alone(int);
void put(int);
/// Documented, so first.
void put(double);
template <Small T> void put(T);
template <Big T> void put(T);

struct Box {
  Box();
  Box(int);
  ~Box();
  int& get() &;
  int get() const &;
  void get(int);
};

} // namespace f
