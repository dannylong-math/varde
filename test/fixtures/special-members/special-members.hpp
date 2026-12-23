#pragma once
namespace f {
struct Base {
  explicit Base(int);
};
template <class T> class Holder : Base {
 public:
  Holder() = delete;
  explicit(sizeof(T) > 4) Holder(T value)
      : Base(1), value_{value}, list_{1, 2} {}
  Holder(const Holder& other) noexcept(noexcept(T(1))) = default;
  Holder& operator=(Holder&&) & = default;
  template <class U> Holder(U first, U second) try : Base(2), value_(first) {} catch (...) {}
  virtual ~Holder();

 private:
  T value_;
  int list_[2];
};
template <class T> Holder<T>::~Holder() {}
}  // namespace f
