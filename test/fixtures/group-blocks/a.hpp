#pragma once
/// @defgroup core Core
/// @addtogroup extra

namespace f {

/// @ingroup core
/// @{
/// One.
void one();
/// Two, but elsewhere.
/// @ingroup extra
void two();
struct Three { int member; };
/// @}

/// @addtogroup core
/// More of it.
/// @{
/// Four.
void four();
/// @name Block
/// @ingroup extra
/// @{
/// Five.
int five;
/// Six, only this one.
/// @ingroup core
int six;
/// @}
/// @}

/// @}
void after();
/// @{
void open();

} // namespace f
