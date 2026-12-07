#include "language.hpp"
#include <cctype>
#include <fstream>
#include <set>

namespace rgl {
Error::Error(Position at, const std::string &message)
    : std::runtime_error(message), where(std::move(at)) {}
std::string readText(const std::string &path, size_t limit) {
  std::ifstream file(path, std::ios::binary | std::ios::ate);
  if (!file || file.tellg() < 0 || static_cast<size_t>(file.tellg()) > limit)
    throw std::runtime_error("Cannot read " + path);
  std::string result(static_cast<size_t>(file.tellg()), '\0');
  file.seekg(0);
  if (!file.read(result.data(), result.size()))
    throw std::runtime_error("Incomplete read: " + path);
  return result;
}

namespace {
struct Token {
  std::string text;
  Position at;
};
bool letter(char c) {
  return std::isalpha(static_cast<unsigned char>(c)) || c == '_';
}
bool digit(char c) { return c >= '0' && c <= '9'; }
std::vector<Token> lex(const std::string &s, const std::string &file) {
  std::vector<Token> out;
  size_t i = 0, start = 0;
  int row = 1, col = 1;
  while (i < s.size()) {
    start = i;
    char c = s[i++];
    Position pos{file, row, col};
    if (c == '\n') {
      out.push_back({"\n", pos});
      ++row;
      col = 1;
      continue;
    }
    if (c == '#') {
      while (i < s.size() && s[i] != '\n')
        ++i;
    } else if (c == ' ' || c == '\t' || c == '\r') {
    } else {
      if (letter(c))
        while (i < s.size() && (letter(s[i]) || digit(s[i])))
          ++i;
      else if (digit(c)) {
        while (i < s.size() && digit(s[i]))
          ++i;
        if (i + 1 < s.size() && s[i] == '.' && digit(s[i + 1])) {
          ++i;
          while (i < s.size() && digit(s[i]))
            ++i;
        }
      } else if (c == '"') {
        bool closed = false;
        while (i < s.size() && s[i] != '\n') {
          char ch = s[i++];
          if (ch == '"') {
            closed = true;
            break;
          }
          if (ch == '\\' && i < s.size() && s[i] != '\n')
            ++i;
        }
        if (!closed)
          throw Error(pos, "Unterminated string");
      } else if (std::string("=<>!").find(c) != std::string::npos &&
                 i < s.size() && s[i] == '=')
        ++i;
      else if (std::string("()[]+-*/.,=<>!").find(c) == std::string::npos)
        throw Error(pos, "Unexpected character");
      out.push_back({s.substr(start, i - start), pos});
    }
    col += static_cast<int>(i - start);
  }
  out.push_back({"", {file, row, col}});
  return out;
}
const std::map<std::string, int> ranks{
    {"or", 1}, {"and", 2}, {"==", 3}, {"!=", 3}, {"<", 4}, {">", 4},
    {"<=", 4}, {">=", 4},  {"+", 5},  {"-", 5},  {"*", 6}, {"/", 6}};
class Parser {
  std::vector<Token> tokens;
  size_t i = 0;
  int depth = 0;
  struct Guard {
    int &depth;
    Guard(int &d, Position p) : depth(d) {
      if (++d > 128)
        throw Error(p, "Nesting limit exceeded");
    }
    ~Guard() { --depth; }
  };
  const Token &cur() const { return tokens.at(i); }
  bool take(const std::string &v) {
    if (cur().text != v)
      return false;
    ++i;
    return true;
  }
  void need(const std::string &v) {
    if (!take(v))
      throw Error(cur().at, "Expected '" + v + "'");
  }
  void lines() {
    while (take("\n")) {
    }
  }
  void eol() {
    if (!cur().text.empty() && !take("\n"))
      throw Error(cur().at, "Expected end of line");
    lines();
  }
  std::string id(bool allowSelf = false) {
    auto t = cur();
    if (t.text.empty() || !letter(t.text[0]) || t.text == "__proto__" ||
        t.text == "prototype" || t.text == "constructor" ||
        (!allowSelf && t.text == "self"))
      throw Error(t.at, "Expected a valid identifier");
    ++i;
    return t.text;
  }
  std::vector<Node> arguments(const std::string &end) {
    std::vector<Node> args;
    if (!take(end)) {
      do {
        args.push_back(expr());
      } while (take(","));
      need(end);
    }
    return args;
  }
  Node expr(int rank = 0) {
    Guard guard(depth, cur().at);
    auto t = cur();
    Node n{"literal", "", t.at};
    if (take("[")) {
      n.op = "list";
      n.args = arguments("]");
    } else if (take("(")) {
      n = expr();
      need(")");
    } else if (take("-") || take("!") || take("not")) {
      n.op = "unary";
      n.name = t.text;
      n.args = {expr(7)};
    } else if (take("new")) {
      n.op = "new";
      n.name = id();
      need("(");
      n.args = arguments(")");
    } else if (!t.text.empty() &&
               (digit(t.text[0]) || t.text[0] == '"' || t.text == "true" ||
                t.text == "false" || t.text == "null")) {
      ++i;
      n.literal = Json::parse(t.text, nullptr, false);
      if (n.literal.is_discarded())
        throw Error(t.at, "Invalid literal");
    } else {
      n.op = "name";
      n.name = id(true);
    }
    int chain = 0;
    while (take(".")) {
      if (++chain > 128)
        throw Error(cur().at, "Expression too long");
      auto pos = cur().at;
      auto key = id();
      Node member{"member", key, pos};
      if (take("(")) {
        member.op = "call";
        member.args = arguments(")");
      }
      member.args.insert(member.args.begin(), std::move(n));
      n = std::move(member);
    }
    while (ranks.contains(cur().text) && ranks.at(cur().text) > rank) {
      if (++chain > 128)
        throw Error(cur().at, "Expression too long");
      auto op = cur();
      ++i;
      auto rhs = expr(ranks.at(op.text));
      Node result{"binary", op.text, op.at};
      result.args = {std::move(n), std::move(rhs)};
      n = std::move(result);
    }
    return n;
  }
  std::vector<Node> block() {
    Guard guard(depth, cur().at);
    std::vector<Node> out;
    while (!cur().text.empty() && cur().text != "end" && cur().text != "else" &&
           cur().text != "case" && cur().text != "default") {
      Node n{cur().text, "", cur().at};
      if (take("if")) {
        n.args = {expr()};
        need("then");
        eol();
        n.body = block();
        if (take("else")) {
          eol();
          n.alternate = block();
        }
        need("end");
      } else if (take("while")) {
        n.args = {expr()};
        eol();
        n.body = block();
        need("end");
      } else if (take("for")) {
        need("each");
        n.name = id();
        need("in");
        n.args = {expr()};
        eol();
        n.body = block();
        need("end");
      } else if (take("switch")) {
        n.args = {expr()};
        eol();
        while (take("case")) {
          Node c{"case", "", cur().at};
          c.args = {expr()};
          eol();
          c.body = block();
          n.body.push_back(std::move(c));
        }
        if (take("default")) {
          eol();
          n.alternate = block();
        }
        need("end");
      } else if (take("let") || take("set")) {
        if (take("self")) {
          need(".");
          n.name = "self." + id();
        } else
          n.name = id();
        need("=");
        n.args = {expr()};
      } else if (take("return")) {
        if (cur().text != "\n" && !cur().text.empty())
          n.args = {expr()};
      } else {
        n.op = "eval";
        n.args = {expr()};
      }
      eol();
      out.push_back(std::move(n));
    }
    return out;
  }

public:
  Parser(const std::string &s, const std::string &f) : tokens(lex(s, f)) {}
  Program parse() {
    Program p;
    lines();
    while (!cur().text.empty()) {
      auto at = cur().at;
      bool contract = take("interface");
      if (!contract)
        need("class");
      auto name = id();
      if (p.contains(name))
        throw Error(at, "Duplicate type " + name);
      Type type{contract, at, {}, {}};
      if (!contract && take("implements")) {
        do {
          type.interfaces.push_back(id());
        } while (take(","));
      }
      eol();
      while (take("method")) {
        auto pos = cur().at;
        auto key = id();
        if (type.methods.contains(key))
          throw Error(pos, "Duplicate method " + key);
        Method m{{}, {}, pos};
        need("(");
        std::set<std::string> used;
        if (!take(")")) {
          do {
            auto param = id();
            if (!used.insert(param).second)
              throw Error(pos, "Duplicate parameter");
            m.params.push_back(param);
          } while (take(","));
          need(")");
        }
        eol();
        if (!contract) {
          m.body = block();
          m.endLine = cur().at.line;
          need("end");
          eol();
        }
        type.methods.emplace(key, std::move(m));
      }
      need("end");
      eol();
      p.emplace(name, std::move(type));
    }
    for (const auto &[name, type] : p)
      for (const auto &iface : type.interfaces) {
        if (!p.contains(iface) || !p.at(iface).contract)
          throw Error(type.at, "Unknown interface " + iface);
        for (const auto &[key, method] : p.at(iface).methods)
          if (!type.methods.contains(key) ||
              type.methods.at(key).params.size() != method.params.size())
            throw Error(type.at, name + " must implement " + key);
      }
    return p;
  }
};
} // namespace
Program compile(const std::string &s, const std::string &file) {
  return Parser(s, file).parse();
}
} // namespace rgl
