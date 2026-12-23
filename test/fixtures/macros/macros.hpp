#pragma once
#define F_SIZE 16  // bytes
#define F_EMPTY
#define F_MAX(a, b) ((a) > (b) ? (a) : (b))
#define F_LOG(format, ...) log(format, __VA_ARGS__)
#define F_GNU(args...) log(args)
#define F_NONE() 0
#  define F_LONG(x) \
  do {              \
  } while (x)
#define F_API __attribute__((visibility("default")))
#define F_INLINE static inline
#undef F_SIZE
#define F_SIZE 32
namespace f {
F_API int exported(int x);
struct F_API Api {
  F_INLINE int twice(int x) { return F_MAX(x, 1); }
};
extern int sized[F_SIZE];
using Big = int[F_MAX(1, 2)];
}  // namespace f
