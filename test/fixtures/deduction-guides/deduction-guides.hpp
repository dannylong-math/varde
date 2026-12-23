#pragma once
namespace f {
template <class T> struct Box {
  Box(T*, int);
};
template <class T> Box(T* value, int count = 1) -> Box<T>;
explicit Box(const char*) -> Box<char>;
template <class T> requires(sizeof(T) > 1) Box(T) -> Box<T>;
}  // namespace f
