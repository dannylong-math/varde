#pragma once
namespace f {
struct Point {};
int plain();
int none(void);
Point move(const Point& from, Point* to, int);
Point move(Point from);
double scale(double x, double factor = 2.0 * (1 + 1));
static inline constexpr int twice(int x) { return 2 * x; }
consteval int always(int x) { return x; }
void safe(Point p) noexcept;
void maybe(Point p) noexcept(sizeof(Point) == 1);
int print(const char* format, ...);
auto trailing(Point p) -> const Point&;
int sum(const int (&values)[3], int rest[]);
void call(void (*action)(int code, Point), Point (Point::*member)() const);
Point (*choose(int which))(Point);
int tried(int x) try { return x; } catch (...) { return 0; }
}  // namespace f
