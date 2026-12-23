#pragma once
#define F_USE(name) using Base::name;
namespace f {
/// Has members.
struct Base {
  /// From a number.
  Base(int);
  /// Goes.
  void go();
  /// Goes far.
  void go(int);
  /// How big.
  int size;
  typedef int type;
  template <class T> void tell();
  enum E { one };
 protected:
  void help();
 private:
  void secret();
};
/// Takes arguments.
template <int d, class T>
struct Table {
  /// From a size.
  Table(int);
  /// Empties it.
  void reinit(T);
  using value = T;
};
namespace detail { struct Hidden { int inner; }; }

/// Uses them.
struct A : protected Base, detail::Hidden {
  /// Starts in the same way.
  using Base::Base;
  using Base::go;
  int go(char);
  using Base::size, Base::type;  ///< The type.
  using Base::tell;
  using Base::one;
  using Base::operator=;
  using detail::Hidden::inner;
 protected:
  /// Helps @ref go.
  using Base::help;
 private:
  /** Out of sight. */ using Base::E;
  F_USE(E::one)
};
/// In a template.
template <class T>
struct B : Table<3, T>, T {
  using Parent = Table<3, T>;
  using Table<3, T>::reinit;
  using typename Table<3, T>::value;
  using Table<3, T>::Table;
  using Parent::Parent;
  /// @name Of the other
  /// @{

  using T::x;
  using T::operator=;
  /// @}
};
/// Of an instance.
struct C : Table<1, int> {
  using Table<1, int>::reinit;
  using Table::Table;
};
}
