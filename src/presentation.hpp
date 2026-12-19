#pragma once

#include "game.hpp"
#include <json.hpp>

namespace orbit {
// Constant metadata shipped once at startup, and live computed values.
// GameState itself stays free of transport and UI dependencies.
nlohmann::json catalog(const Game& game);
nlohmann::json detail(const Game& game);
} // namespace orbit
