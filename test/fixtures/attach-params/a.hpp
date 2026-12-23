#pragma once
namespace f {

/// About go.
void go(int a, ///< First [K].
        /** Second. */
        double b,
        int c /**< Third. */);

template <class T, ///< A type.
          int N    ///< A number.
          >
void both(T t);

/// Has both ways.
/// @param x From the command.
void twice(int x ///< From the side.
);

void nameless(int ///< Nobody.
);

} // namespace f
