#pragma once
#define F_DECLARE(name) int name(int value); struct name##_tag { int field; }
#define F_GETTER(type, name) type name() const { return name##_; }
#define F_BEGIN namespace f {
#define F_END }
F_BEGIN
F_DECLARE(go);
struct S {
  F_GETTER(int, size)
  F_GETTER(double, weight)
  int after;
 private: int size_; double weight_;
};
F_END
