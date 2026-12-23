#pragma once
/// @defgroup properties Properties
/// What a state has.
/// @{
/// @defgroup heat Heat capacity
/// Two of them.
/// @defgroup mixed Mixed kinds
/// @}
/// @defgroup lonely No parent

namespace f {

/// At constant volume.
/// @ingroup heat
void cv();
/// At constant pressure.
/// @ingroup heat
void cp();
/// @ingroup heat
#define F_HEAT 1

/// @ingroup mixed
struct State {};
/// @ingroup mixed
void state();
/// @ingroup mixed
enum class Kind { a };

/// @ingroup lonely
void alone();

/// @ingroup nowhere
void lost();

} // namespace f
