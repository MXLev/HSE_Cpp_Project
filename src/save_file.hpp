#pragma once

#include <filesystem>
#include <optional>
#include <string>

namespace orbit {

// The main file is replaced only after a complete temporary file is closed.
// Keep the previous good generation recoverable if the newest file is damaged.
class SaveFile {
public:
    explicit SaveFile(std::filesystem::path path);
    [[nodiscard]] std::optional<std::string> read(bool backup) const;
    void write(const std::string& data, bool preserveBackup = false) const;
    [[nodiscard]] SaveFile sibling(const char* suffix) const;
    [[nodiscard]] bool enabled() const { return !path_.empty(); }
private:
    std::filesystem::path path_;
};

std::filesystem::path defaultSavePath();

} // namespace orbit
