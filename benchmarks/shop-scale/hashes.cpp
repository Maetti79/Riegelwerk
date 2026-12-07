#include "vault.hpp"
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <thread>
#include <vector>

// Fixture-only. Use the same Argon2id function and independent random salt as the native server.
int main(int argc, char **argv) {
  if(argc!=3) return 2;
  std::ifstream input(argv[1]);
  std::string secret;
  if (!std::getline(input,secret) || secret.size()<32) return 2;
  std::ofstream out(argv[2],std::ios::app);
  if (!out) return 2;
  std::string entered[2];
  try {
    for (int first=1;first<=2000;first+=2) {
      auto compute = [&](int slot) {
        std::ostringstream password;
        password << secret << '-' << std::setw(4) << std::setfill('0') << first+slot;
        entered[slot]=rgl::hashPassword(password.str());
      };
      { std::jthread worker(compute,0); compute(1); }
      out << entered[0] << '\n' << entered[1] << '\n';
      out.flush();
    }
  } catch(const std::exception &e) {
    std::cerr << e.what() << '\n';return 1;
  }
}
