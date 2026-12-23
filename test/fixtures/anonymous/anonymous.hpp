#pragma once
namespace f {
union Number {
  int whole;
  double real;
};
struct S {
  union {
    int a;
    float b;
  };
  union {
    long c;
  };
  struct {
    int depth;
  } inner;
};
typedef struct { int member; } Named;
namespace {
struct Local {};
}  // namespace
}  // namespace f
