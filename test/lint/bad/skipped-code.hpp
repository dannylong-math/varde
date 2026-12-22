#pragma once
namespace f {

#ifdef F_EXTRA
  /// Only with F_EXTRA.
  void extra();
#endif

/// Always.
void always();

} // namespace f
