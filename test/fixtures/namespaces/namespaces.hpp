#pragma once
int global;
namespace f {
int a;
namespace detail { int hidden; }
}
namespace f::deep::inline v1 {
int b;
}
namespace f { inline namespace [[deprecated]] old { int c; } }
namespace [[deprecated("x")]] g { using f::a; }
extern "C" {
int c_function(int x);
namespace f { extern int d; }
}
extern "C" int single();
extern "C++" { namespace f { void nested(); } }
