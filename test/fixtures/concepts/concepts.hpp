#pragma once
namespace f {
template <class T, class U> concept Same = __is_same(T, U);
struct Tag {
  static constexpr int id = 3;
};
template <class E>
concept Model =
    requires(const E& e, double* out, Tag tag) {
      /// Calculates.
      { e.calc(out) } -> Same<void>;
      { e.size() } noexcept;  ///< The size.
      typename E::value_type;
      requires Same<E, Tag> ||
          requires { e.other(); };
      e.go(tag, Tag::id);
    };
template <class T>
concept Both = Model<T> && !Same<T, int> && requires { sizeof(T); } && requires(T a) { a + 1; a - 1; };
}  // namespace f
