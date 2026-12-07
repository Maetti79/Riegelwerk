#pragma once
#include "language.hpp"

namespace rgl {
// Stop the parser while opening a container, before constructing its children.
inline Json inputJson(const std::string &text, bool strict = false) {
  struct TooDeep {};
  try {
    return Json::parse(
        text,
        [](int depth, Json::parse_event_t event, Json &) {
          using Event = Json::parse_event_t;
          if (depth >= 48 &&
              (event == Event::object_start || event == Event::array_start))
            throw TooDeep{};
          return true;
        },
        strict);
  } catch (const TooDeep &) {
    if (strict)
      throw RequestError(400, "form");
    return Json(Json::value_t::discarded);
  }
}
} // namespace rgl
