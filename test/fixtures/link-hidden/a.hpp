#pragma once
namespace f {

int shadowed;
void helper();

namespace detail {
struct Impl { void run(); };
int shadowed;
/// Hidden, so its links count for nobody: @ref nothing.
void helper();
}

/// Uses `detail::Impl`, detail::Impl and `Impl`.
/// @see detail::Impl
struct Api : detail::Impl {
  detail::Impl impl;
  /// Runs `run`.
  void go();
  /// Its own `secret`.
  void tell();
private:
  int secret;
};
int secret;

/// Not `detail::shadowed`, but `shadowed`.
/// @throws detail::Impl Never.
void quiet();

} // namespace f
