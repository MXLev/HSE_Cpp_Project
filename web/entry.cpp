// An instance belongs to one Web Worker. The same Session class handles the
// desktop window, the local HTTP server and the static WebAssembly version.
#include "session.hpp"

#include <emscripten/emscripten.h>
#include <exception>
#include <string>

extern "C" EMSCRIPTEN_KEEPALIVE const char* orbit_request(const char* body) {
    try {
        static orbit::Session session("/", "/saves/game.json");
        static std::string response;
        response = session.request(body);
        // cwrap copies the UTF-8 string before the next request can run.
        return response.c_str();
    } catch (const std::exception&) {
        return nullptr;
    }
}
