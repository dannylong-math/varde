#pragma once
#define F_RULE(T) T(const T&); ~T() {}
#define F_ALIAS(n) using n = int
#define F_DERIVED(N, B) struct N : B {}
#define F_DECL(name) int name(int, double second)
#define F_LATE(name) auto name() const&& -> int
#define F_ARRAY [4]
#define F_ALIGN(n) __attribute__((aligned(n)))
#define F_UNUSED [[maybe_unused]]
namespace f {
struct Base {};
struct A {
  F_RULE(A)
  F_LATE(late);
};
F_ALIAS(Number);
F_DERIVED(Child, Base);
F_DECL(go);
extern int four F_ARRAY;
F_ALIGN(8) extern int aligned;
inline int marked F_UNUSED = 1;
}  // namespace f
