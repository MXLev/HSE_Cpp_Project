#pragma once

#include <chrono>
#include <filesystem>
#include <functional>
#include <memory>
#include <string>
#include <string_view>

namespace orbit {

// Only the transport changes between a native window and a local browser.
// Both send the same commands and get authoritative snapshots from C++.
class Session {
public:
    using Now = std::function<std::chrono::steady_clock::time_point()>;
    Session(std::filesystem::path assets, std::filesystem::path save);
    // Test seam: drive the real command loop without wall-clock sleeps.
    Session(std::filesystem::path assets, std::filesystem::path save, Now now);
    ~Session();
    Session(const Session&) = delete;
    Session& operator=(const Session&) = delete;
    std::string request(std::string_view command);

private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
};

} // namespace orbit
