#pragma once
/// Not ours.
void elsewhere();
/// A documented macro.
#define F_ON 1
#define F_OFF 0

namespace f {

/// @internal
/// For us only.
struct Secret {
  /// Inside it.
  int member;
};

/// Seen.
///
/// @internal
/// Not this part.
void partly();

namespace detail {
struct Hidden {};
namespace deeper {
void f();
}
}
namespace sub::impl {
void g();
}

namespace {
/// In an anonymous namespace.
int unnamed;
}

/// Uses hidden things.
struct Shown : detail::Hidden {
  Secret make(detail::Hidden h);

protected:
  int prot;

private:
  int priv;
  struct Inner { int x; };
};

} // namespace f
