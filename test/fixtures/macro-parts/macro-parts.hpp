#pragma once
#define F_STRUCT struct
#define F_ENUM enum class
#define F_NAMESPACE namespace
#define F_EXPORT __attribute__((visibility("default")))
#define F_OLD __attribute__((deprecated))
#define F_OLD_EXPORT F_EXPORT F_OLD
#define F_NAMED(n) __attribute__((annotate(n)))
#define F_FAST inline F_NAMED("fast")
#define F_EXPORT_STRUCT struct F_EXPORT
#define F_FINAL final
#define F_LATER [[deprecated]]
#define F_VALUE = 3
#define F_BEGIN namespace f {
#define F_END }
#define F_PUSH _Pragma("GCC diagnostic push")
#define F_POP _Pragma("GCC diagnostic pop")
#define F_SLOTS
#define F_SIGNALS public
#define F_TEMPLATE template <class T>
#define F_TEMPLATE_OF(...) template <class __VA_ARGS__>
F_BEGIN
int within();
F_END
int after();
namespace f {
F_PUSH
int pushed();
F_POP
_Pragma("GCC diagnostic push") int direct();
_Pragma("GCC diagnostic pop")
F_OLD_EXPORT int nested();
F_FAST int fast() { return 1; }
class F_OLD_EXPORT Marked {};
struct Base {};
class Last F_FINAL : public Base { int a; };
struct Alone F_FINAL { int b; };
using Old F_LATER = int;
using Older __attribute__((deprecated)) = int;
enum Level { low F_LATER = 2, middle __attribute__((deprecated)), high F_VALUE };
extern int spaced __attribute__((aligned(8)));
struct Window {
 public F_SLOTS:
  void refresh();
 F_SIGNALS:
  void closed();
};
F_NAMESPACE inner { int z(); }
F_ENUM Zone : short { a };
F_EXPORT_STRUCT Shown {};
F_STRUCT Plain { int x; };
F_TEMPLATE T from(T value);
F_TEMPLATE_OF(T, class U) struct Both {};
}  // namespace f
