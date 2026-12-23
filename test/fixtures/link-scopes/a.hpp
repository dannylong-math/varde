#pragma once
namespace f {

struct Root {
  void inherited();
};
struct Base : Root {
  int member;
  struct Nested {};
};
enum Plain { unscoped };
enum class Strong { scoped };
inline namespace v1 {
void versioned();
}

/// `Box`, `member`, `inherited()`, `Nested`, `own`, `outer` and `Base::Nested`.
///
/// Text with own(), Box::own, inherited() and f::outer(); but own alone is a word.
template <class T>
struct Box : Base {
  /// `own` itself, `Box`, `T` and `value`.
  void own(int value);
  /// Makes a `Box::Inner`, as in `x.own()` or `std::move`.
  struct Inner {
    /// Sees `own`, `Inner` and `outer`.
    int deep;
  };
};

/// `unscoped`, `scoped`, `Strong::scoped`, `versioned` and `f::v1::versioned`.
void outer();

namespace inner {
/// `outer`, `inner::again`, `::f::outer` and `::outer`.
void again();
}

} // namespace f
