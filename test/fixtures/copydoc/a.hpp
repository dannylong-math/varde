#pragma once
namespace f {

/// Source [K].
///
/// Its body, see far().
/// @param x An x.
/// @param y A y.
/// @return A result [Pa].
int source(int x, int y);
/// Far away.
void far();

/// @copydoc source()
int all(int x, int y);

/// Own brief.
///
/// Own body.
/// @param x Own x.
/// @copydoc source()
int own(int x, int y);

/// @copybrief source()
int brief(int x);

/// Own.
/// @copydetails source()
int details(int x, int y);

/// @copydoc source
int fewer(int x);

/// @copydoc round_b
void round_a();
/// @copydoc round_a
void round_b();

/// @copydoc nothing
void lost();
/// @copydoc bare
void none();
void bare();

/// @copydoc source
int value;

namespace detail {
/// From a hidden one.
void hidden();
}
/// @copydoc detail::hidden()
void shown();

/// For int.
void over(int x);
/// For double.
void over(double x);
/// @copydoc over
void picks(double x);
/// @copydoc over
void cannot(char x);

} // namespace f
