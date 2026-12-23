#pragma once
namespace f {
class Closed {
  template <class T> struct In {};
  template <class T> struct In<T*> {};
  template <> struct In<int> {};
 protected:
  template <class T> static constexpr int size = 0;
  template <class T> static constexpr int size<T*> = 1;
 public:
  template <class T> struct Out {};
  template <class T> struct Out<T*> {};
};
template <class T> struct Call;
template <class R, class... A> struct Call<R(A...)> {};
template <class R> struct Call<R (*)(int count)> {};
}  // namespace f
