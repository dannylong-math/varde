#pragma once
/// @defgroup calculus Calculus
/// Groups see `one`, and @ref f::one too.
namespace f {

/// One. \anchor first
///
/// See @ref two, @ref two "the other", @ref calculus, @ref first and [this](@ref f::two).
void one();

/// Two.
/// @see one, two(int), @ref missing
/// @see x
/// @param x Something.
/// @throws std::runtime_error Sometimes.
/// @throws Error Often.
void two(int x);

struct Error {};

/// Several: @ref over and @ref clash.
void over(int);
void over(char);
namespace a { int clash; }
using namespace a;

/// @ref std::vector is not ours.
///
/// But @ref a::clas is.
void three();

struct Left { int same; };
struct Right { int same; };
struct Both : Left, Right {
  /// Which @ref same?
  void which();
};

} // namespace f
