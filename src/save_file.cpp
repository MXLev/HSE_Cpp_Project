#include "save_file.hpp"

#include <atomic>
#include <chrono>
#include <cstdlib>
#include <fstream>
#include <stdexcept>
#include <utility>
#ifdef _WIN32
#  define NOMINMAX
#  include <windows.h>
#endif

namespace orbit {
namespace fs = std::filesystem;
namespace {
constexpr std::size_t kMaxSaveBytes = 2 * 1024 * 1024;

fs::path withSuffix(fs::path p, const char* suffix) {
    return p += suffix;
}

// Pending files live on the same volume as the destination, so the final
// rename is atomic. Separate names also isolate interrupted and parallel writes.
class Pending {
public:
    explicit Pending(fs::path dest) : path(std::move(dest)) {
        static std::atomic<unsigned> sequence{0};
        const auto stamp = std::chrono::steady_clock::now().time_since_epoch().count();
        path += ".tmp-" + std::to_string(stamp) + "-" + std::to_string(++sequence);
    }
    ~Pending() {
        std::error_code ec;
        fs::remove(path, ec);
    }
    fs::path path;
};

void replace(const fs::path& from, const fs::path& to) {
#ifdef _WIN32
    if (!MoveFileExW(from.c_str(), to.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH))
        throw std::runtime_error("Cannot replace save file");
#else
    fs::rename(from, to);
#endif
}
} // namespace

fs::path defaultSavePath() {
#ifdef _WIN32
    if (auto* p = _wgetenv(L"LOCALAPPDATA")) return fs::path(p) / "Orbit" / "game.json";
#else
#  ifndef __APPLE__
    if (auto* p = std::getenv("XDG_DATA_HOME"); p && *p)
        return fs::path(p) / "orbit" / "game.json";
#  endif
    if (auto* p = std::getenv("HOME"); p && *p)
#  ifdef __APPLE__
        return fs::path(p) / "Library/Application Support/Orbit/game.json";
#  else
        return fs::path(p) / ".local/share/orbit/game.json";
#  endif
#endif
    return {};
}

SaveFile::SaveFile(fs::path path) : path_(std::move(path)) {}

SaveFile SaveFile::sibling(const char* suffix) const {
    return enabled() ? SaveFile(withSuffix(path_, suffix)) : SaveFile({});
}

std::optional<std::string> SaveFile::read(bool backup) const {
    if (!enabled()) return std::nullopt;
    const auto file = backup ? withSuffix(path_, ".bak") : path_;
    if (!fs::exists(file)) return std::nullopt;
    if (!fs::is_regular_file(file)) throw std::runtime_error("Expected a save file");
    const auto size = fs::file_size(file);
    if (size > kMaxSaveBytes) throw std::runtime_error("Save is too large");
    std::ifstream input(file, std::ios::binary);
    std::string data(static_cast<std::size_t>(size), '\0');
    if (!input.read(data.data(), static_cast<std::streamsize>(size)))
        throw std::runtime_error("Failed reading save");
    return data;
}

void SaveFile::write(const std::string& data, bool preserveBackup) const {
    if (!enabled()) return;
    if (data.size() > kMaxSaveBytes) throw std::runtime_error("Save is too large");
    if (path_.has_parent_path()) fs::create_directories(path_.parent_path());
    const Pending pending(path_);
    {
        std::ofstream output;
        output.exceptions(std::ios::badbit | std::ios::failbit);
        output.open(pending.path, std::ios::binary | std::ios::trunc);
        output.write(data.data(), static_cast<std::streamsize>(data.size()));
        output.close();
    }
    if (!preserveBackup && fs::is_regular_file(path_)) {
        const auto backup = withSuffix(path_, ".bak");
        const Pending backupPending(backup);
        fs::copy_file(path_, backupPending.path);
        replace(backupPending.path, backup);
    }
    replace(pending.path, path_);
}
} // namespace orbit
