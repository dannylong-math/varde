#pragma once
namespace f {
struct Base {
  virtual void pure() const = 0;
  virtual int all(int x) volatile;
  virtual void last();
};
struct A : Base {
  void pure() const override;
  int all(int x) volatile override { return x; }
  void last() final;
  static int counted(int x);
  int left() &;
  int right() const&&;
  void self(this const A& me, int x);
  template <class Self> auto&& any(this Self&& me) { return me; }
  auto trailing() const noexcept -> int;
};
}  // namespace f
