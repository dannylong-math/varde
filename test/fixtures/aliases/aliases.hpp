#pragma once
namespace f {
template <class T> struct Box {
  using type = T;
  struct In {};
};
template <class T> concept Any = true;
using Plain = Box<int>;
using Member = Box<Box<int>>::type;
template <class T, Any U = int> using Nested = typename Box<T>::type;
template <class T> requires Any<T> using Limited = Box<T>*;
using Callback = Box<int>::In (*)(int, Plain);
typedef unsigned long Size, *SizePointer;
typedef int Function(int count);
typedef Plain (*Pointer)(Plain p);
Nested<Plain> use(Limited<int> x);
}  // namespace f
