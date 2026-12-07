#include "language.hpp"
#include <chrono>
#include <cmath>
#include <deque>
#include <optional>

namespace rgl {
namespace {
using Scope = std::map<std::string, Json>;
struct Object {
  std::string type;
  Scope fields;
};
bool truth(const Json &v) {
  if (v.is_null())
    return false;
  if (v.is_boolean())
    return v.get<bool>();
  if (v.is_number())
    return v.get<double>() != 0;
  if (v.is_string())
    return !v.get_ref<const std::string &>().empty();
  return true;
}
std::string str(const Json &v) {
  return v.is_string() ? v.get<std::string>() : v.dump();
}
class Machine {
  const Program &p;
  const Host &host;
  std::deque<Object> objects;
  size_t steps = 0, depth = 0;
  const std::chrono::steady_clock::time_point deadline =
      std::chrono::steady_clock::now() + std::chrono::seconds(30);
  void step(const Position &at) {
    if (++steps > 10000 || std::chrono::steady_clock::now() > deadline)
      throw Error(at, "Execution budget exceeded");
  }
  // Binary JSON has no textual representation in the RGL input language. Only
  // the VM issues these handles.
  Json handle(size_t i) {
    return Json::binary(
        {static_cast<unsigned char>(i >> 8), static_cast<unsigned char>(i)});
  }
  Object &object(const Json &ref, const Position &at) {
    if (!ref.is_binary() || ref.get_binary().size() != 2)
      throw Error(at, "Expected an object");
    const auto &b = ref.get_binary();
    return objects.at(size_t(b[0]) * 256 + b[1]);
  }
  static bool containsHandle(const Json &v) {
    std::vector<const Json *> pending{&v};
    while (!pending.empty()) {
      const auto *node = pending.back();
      pending.pop_back();
      if (node->is_binary())
        return true;
      if (node->is_structured())
        for (const auto &child : *node)
          pending.push_back(&child);
    }
    return false;
  }
  Json make(const std::string &name, const Json &args, Position at) {
    if (!p.contains(name) || p.at(name).contract)
      throw Error(at, "Unknown class " + name);
    auto ref = handle(objects.size());
    objects.push_back({name, {}});
    if (p.at(name).methods.contains("init"))
      call(ref, "init", args, at);
    else if (!args.empty())
      throw Error(at, "Constructor takes no arguments");
    return ref;
  }
  Json val(const Node &n, Scope &s) {
    step(n.at);
    if (n.op == "literal")
      return n.literal;
    if (n.op == "name") {
      if (!s.contains(n.name))
        throw Error(n.at, "Unknown name " + n.name);
      return s.at(n.name);
    }
    if (n.op == "member") {
      auto v = val(n.args[0], s);
      if (v.is_binary()) {
        auto &f = object(v, n.at).fields;
        return f.contains(n.name) ? f.at(n.name) : Json(nullptr);
      }
      if (n.name == "length" && (v.is_array() || v.is_string()))
        return v.is_array() ? v.size()
                            : v.get_ref<const std::string &>().size();
      return v.contains(n.name) ? v.at(n.name) : Json(nullptr);
    }
    if (n.op == "call" || n.op == "list" || n.op == "new") {
      Json args = Json::array();
      for (size_t i = (n.op == "call"); i < n.args.size(); ++i)
        args.push_back(val(n.args[i], s));
      if (n.op == "list")
        return args;
      if (n.op == "new")
        return make(n.name, args, n.at);
      const auto &base = n.args.front();
      if (base.op == "name" && !s.contains(base.name)) {
        if (!host || containsHandle(args))
          throw Error(n.at, "Invalid host call " + base.name + "." + n.name);
        try {
          return host(base.name + "." + n.name, args);
        } catch (const RequestError &) {
          throw;
        } catch (const Error &) {
          throw;
        } catch (const std::exception &e) {
          throw Error(n.at, e.what());
        }
      }
      return call(val(base, s), n.name, args, n.at);
    }
    auto a = val(n.args[0], s);
    if (n.op == "unary") {
      if (n.name != "-")
        return !truth(a);
      if (!a.is_number())
        throw Error(n.at, "Expected a number");
      return -a.get<double>();
    }
    if (n.name == "and" && !truth(a))
      return false;
    if (n.name == "or" && truth(a))
      return true;
    auto b = val(n.args[1], s);
    if (n.name == "and" || n.name == "or")
      return truth(b);
    if (n.name == "==")
      return a == b;
    if (n.name == "!=")
      return a != b;
    if (n.name == "<")
      return a < b;
    if (n.name == "<=")
      return a <= b;
    if (n.name == ">")
      return a > b;
    if (n.name == ">=")
      return a >= b;
    if (n.name == "+" && (a.is_string() || b.is_string())) {
      auto left = str(a), right = str(b);
      if (left.size() + right.size() > 1024 * 1024)
        throw Error(n.at, "String too large");
      return left + right;
    }
    if (!a.is_number() || !b.is_number())
      throw Error(n.at, "Expected numeric operands");
    double x = a.get<double>(), y = b.get<double>();
    double v = n.name == "+"   ? x + y
               : n.name == "-" ? x - y
               : n.name == "*" ? x * y
                               : x / y;
    if (!std::isfinite(v))
      throw Error(n.at, "Non-finite result");
    if (std::trunc(v) == v && std::abs(v) <= 9007199254740991.0)
      return static_cast<int64_t>(v);
    return v;
  }
  std::optional<Json> run(const std::vector<Node> &body, Scope &s) {
    for (const auto &n : body) {
      step(n.at);
      if (n.op == "return")
        return n.args.empty() ? Json(nullptr) : val(n.args[0], s);
      if (n.op == "let" || n.op == "set") {
        auto v = val(n.args[0], s);
        if (n.name.starts_with("self."))
          object(s.at("self"), n.at).fields[n.name.substr(5)] = std::move(v);
        else
          s[n.name] = std::move(v);
      } else if (n.op == "eval")
        val(n.args[0], s);
      else if (n.op == "if") {
        if (auto r = run(truth(val(n.args[0], s)) ? n.body : n.alternate, s))
          return r;
      } else if (n.op == "while") {
        while (truth(val(n.args[0], s))) {
          step(n.at);
          if (auto r = run(n.body, s))
            return r;
        }
      } else if (n.op == "for") {
        const auto seq = val(n.args[0], s);
        if (!seq.is_array())
          throw Error(n.at, "Expected a list");
        for (const auto &item : seq) {
          step(n.at);
          s[n.name] = item;
          if (auto r = run(n.body, s))
            return r;
        }
      } else if (n.op == "switch") {
        auto v = val(n.args[0], s);
        const auto *branch = &n.alternate;
        for (const auto &c : n.body)
          if (val(c.args[0], s) == v) {
            branch = &c.body;
            break;
          }
        if (auto r = run(*branch, s))
          return r;
      }
    }
    return {};
  }
  Json call(const Json &ref, const std::string &name, const Json &args,
            Position at) {
    step(at);
    if (++depth > 100)
      throw Error(at, "Call depth exceeded");
    const auto &methods = p.at(object(ref, at).type).methods;
    if (!methods.contains(name) ||
        methods.at(name).params.size() != args.size())
      throw Error(at, "Method signature mismatch: " + name);
    Scope s{{"self", ref}};
    const auto &m = methods.at(name);
    for (size_t i = 0; i < args.size(); ++i)
      s.emplace(m.params[i], args[i]);
    auto result = run(m.body, s).value_or(Json(nullptr));
    --depth;
    return result;
  }

public:
  Machine(const Program &program, const Host &h) : p(program), host(h) {}
  Json entry(const std::string &target, const Json &args) {
    auto dot = target.find('.');
    Position at{"<entry>", 1, 1};
    if (dot == std::string::npos || !args.is_array())
      throw Error(at, "Expected Class.method and an argument list");
    auto type = target.substr(0, dot);
    if (p.contains(type))
      at = p.at(type).at;
    auto result =
        call(make(type, Json::array(), at), target.substr(dot + 1), args, at);
    if (containsHandle(result))
      throw Error(at, "Return data across the host boundary");
    return result;
  }
};
} // namespace
Json invoke(const Program &p, const std::string &target, const Json &args,
            Host h) {
  return Machine(p, h).entry(target, args);
}
} // namespace rgl
