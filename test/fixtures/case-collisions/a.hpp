#pragma once
/// @defgroup thing Thing topic
namespace f {

struct thing {};
struct Thing {
  int value;
  int Value;
};
void THING();
template <class T> concept tHing = true;
template <class T> struct Box {};
template <> struct Box<int> {};
struct Box_int {};
template <> struct Box<int*> {};
template <> struct Box<int&> {};

/// @name Thing
/// @{
/// In a family.
void in_family();
/// @}

} // namespace f
namespace F {}
namespace topics { void thing(); }
void global();
