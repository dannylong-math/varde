#pragma once
// Expectations for this file are in ../convert.real.test.ts, worked out by reading it.

#define PLAIN 3
#define CALL(x, ...) (x)

void global_function(void);

namespace lib {

template <class T> concept Sized = requires(const T& t) {
  /// Must know its size.
  { t.size() } -> std::same_as<int>;
};

struct Empty {};

template <Sized T, int N = 3, template <class> class Box = Vec, typename... Rest>
class Widget : public Empty, protected virtual std::vector<T> {
public:
  Widget() = default;
  explicit Widget(int size);
  ~Widget();
  explicit operator bool() const;
  bool operator==(const Widget& other) const;
  T& at(int i) &;
  const T& at(int i) const&;
  static constexpr int limit = 3;
  template <class... As> void call(As&&... as) requires(N > 1);
  friend void swap(Widget& a, Widget& b) noexcept {}
  friend void helper(Widget& w);
  friend class Other;
  enum class Mode { on, off };

protected:
  using value_type = T;

private:
  struct Node {
    union { int a; float b; };
  };
  int count_;
};

Widget(int) -> Widget<S, 1>;

/// Helps.
void helper(Widget& w);

template <Sized T> void use(T value);
template <class T> void use(T value) requires(sizeof(T) > 1);
void use(double (&array)[3], void (*callback)(int, double), int raw[], [[maybe_unused]] const int last, int);
template <> void use<int>(int value);

template <class T> constexpr T pi = T(3);
enum Colour { red, green };
namespace { int hidden; }

} // namespace lib
