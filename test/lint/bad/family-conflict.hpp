#pragma once
/// @defgroup physics Physics
/// @defgroup heat Heat
/// @ingroup physics

namespace f {

/// @name Pressure
/// @{

/// In both.
/// @ingroup heat
void pressure();

/// @}

/// An overload without marker.
void pressure(int);

/// @ingroup heat
void warm();
/// Split.
void warm(int);

} // namespace f
