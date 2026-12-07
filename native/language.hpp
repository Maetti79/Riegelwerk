#pragma once
#include <functional>
#include <map>
#include <nlohmann/json.hpp>
#include <stdexcept>
#include <string>
#include <vector>

namespace rgl {
using Json = nlohmann::json;
struct RequestError : std::runtime_error {
  int status;
  RequestError(int s, const std::string &m)
      : std::runtime_error(m), status(s) {}
};
struct Position {
  std::string file;
  int line, column;
};
struct Error : std::runtime_error {
  Position where;
  Error(Position at, const std::string &message);
};
struct Node {
  std::string op, name;
  Position at;
  Json literal;
  std::vector<Node> args, body, alternate;
};
struct Method {
  std::vector<std::string> params;
  std::vector<Node> body;
  Position at;
  int endLine = 0;
};
struct Type {
  bool contract;
  Position at;
  std::map<std::string, Method> methods;
  std::vector<std::string> interfaces;
};
using Program = std::map<std::string, Type>;
using Host = std::function<Json(const std::string &, const Json &)>;
Program compile(const std::string &source, const std::string &filename);
Json invoke(const Program &, const std::string &target, const Json &args,
            Host host = {});
std::string readText(const std::string &path, size_t limit = 2 * 1024 * 1024);
} // namespace rgl
