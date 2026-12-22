#pragma once
/// @defgroup outer Outer
/// @defgroup heat Heat
/// @ingroup outer
namespace f {

/// @name First
/// @{
/// In the first.
void both();
/// Also in a group.
/// @ingroup heat
void marked();
/// @}

/// @name Second
/// @{
/// In the second.
void both(int);
/// @}

/// Has no marker.
void both(char);

/// @name Third
/// @{
/// In the third.
void third();
/// @}
/// Nobody documents the next one.
void other();
void third(int);

/// The group needs members of its own.
/// @ingroup heat
void warm();

} // namespace f
