#include <orchard/tree.hpp>

#include <iostream>
#include <vector>

int main() {
  //! [plant]
  const orchard::Tree<double> young{1.5};
  const orchard::Tree<double> old{4.0};
  //! [plant]

  //! [harvest]
  const std::vector<orchard::Tree<double>> trees{young, old};
  const double mass = orchard::fruit_mass(trees, 0.15);  // kg
  //! [harvest]
  std::cout << mass << " kg\n";
}
