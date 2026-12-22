#pragma once
#if 0
int never();
#endif
#ifdef __cplusplus
namespace f { int yes(
#  if 0
  long
#  else
  int
#  endif
  x); }
#else
int c_only();
#endif
