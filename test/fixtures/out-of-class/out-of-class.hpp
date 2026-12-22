#pragma once
namespace f {
template <class T> concept C = true;
template <C T> requires(sizeof(T) > 0) struct Box {
  int go(T t) const;
  static int count;
  template <C U> void put(U u);
  struct In;
  operator T() const;
};
template <C T> requires(sizeof(T) > 0) int Box<T>::go(T t) const { return 0; }
template <C T> requires(sizeof(T) > 0) int Box<T>::count = 0;
template <C T> requires(sizeof(T) > 0) template <C U> void Box<T>::put(U u) {}
// libclang doesn't list the parameters in the header of this one, so T stays plain text there.
template <C T> requires(sizeof(T) > 0) struct Box<T>::In { int x; };
template <C T> requires(sizeof(T) > 0) Box<T>::operator T() const { return T(); }
}  // namespace f
