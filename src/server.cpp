#include "session.hpp"
#include "save_file.hpp"
#include <httplib.h>

#include <filesystem>
#include <iostream>
#include <stdexcept>
#include <string>

namespace fs = std::filesystem;

// Portable fallback and integration test target. The Mac app uses an in-process
// WebKit message handler and never starts a network listener.
int main(int argc, char** argv) try {
    int port = 4317;
    auto savePath = orbit::defaultSavePath();
    auto assets = fs::absolute(argv[0]).parent_path() / "assets";
    for (int i = 1; i < argc; ++i) {
        const std::string arg = argv[i];
        if (arg == "--no-save") savePath.clear();
        else if (arg == "--port" && i+1 < argc) port = std::stoi(argv[++i]);
        else if (arg == "--save" && i+1 < argc) savePath = argv[++i];
        else if (arg == "--assets" && i+1 < argc) assets = argv[++i];
        else {
            std::cerr << "orbit-server [--port 4317] [--save PATH | --no-save] [--assets DIR]\n";
            return arg == "--help" ? 0 : 1;
        }
    }
    if (port < 1 || port > 65535) throw std::invalid_argument("Invalid port");
    if (!fs::is_regular_file(assets/"index.html")) throw std::runtime_error("Cannot find assets/index.html");
    orbit::Session session(assets, savePath);
    httplib::Server server;
    const auto host = "127.0.0.1:" + std::to_string(port);
    const auto local = "localhost:" + std::to_string(port);
    server.new_task_queue = [] { return new httplib::ThreadPool(8); };
    server.set_payload_max_length(4096);
    server.set_keep_alive_timeout(2);
    server.set_default_headers({{"Cache-Control", "no-store"}, {"X-Frame-Options", "DENY"},
                                {"X-Content-Type-Options", "nosniff"}});
    server.set_pre_routing_handler([&](const httplib::Request& req, httplib::Response& res) {
        const auto h = req.get_header_value("Host");
        if ((h != host && h != local) || (req.method == "POST" &&
            (req.get_header_value("X-Orbit") != "1" ||
              (req.has_header("Origin") && req.get_header_value("Origin") != "http://" + h)))) {
            res.status = 403;
            return httplib::Server::HandlerResponse::Handled;
        }
        return httplib::Server::HandlerResponse::Unhandled;
    });
    server.Post("/api", [&](const httplib::Request& req, httplib::Response& res) {
        res.set_content(session.request(req.body), "application/json; charset=utf-8");
    });
    if (!server.set_mount_point("/", assets.string())) throw std::runtime_error("Cannot mount assets");
    if (!server.bind_to_port("127.0.0.1", port)) throw std::runtime_error("Port in use. Try --port 4318");
    std::cout << "Orbit  http://" << host << "/   (Ctrl+C to stop)" << std::endl;
    return server.listen_after_bind() ? 0 : 1;
} catch (const std::exception& e) {
    std::cerr << "Orbit: " << e.what() << '\n';
    return 1;
}
