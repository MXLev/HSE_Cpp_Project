#include "session.hpp"
#include "codec.hpp"
#include "presentation.hpp"
#include "save_file.hpp"

#include <algorithm>
#include <mutex>
#include <utility>

namespace orbit {
namespace {
using json = nlohmann::json;
using namespace std::chrono;
constexpr int kSaveVersion = 2;

struct Settings {
    std::string theme = "dark";
    bool sound = true;
    int volume = 55;
    bool motion = true, autoPause = true, pauseOnMessage = true;
    int scale = 100;
    std::string graphics = "high";
};
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Settings, theme, sound, volume, motion, autoPause,
                                   pauseOnMessage, scale, graphics)

Settings patchSettings(Settings base, const json& patch) {
    if (!patch.is_object()) throw std::invalid_argument("Settings");
    auto next = json(base);
    for (const auto& [key, value] : patch.items()) {
        const auto& original = next.at(key);
        if (original.is_number_integer()) codec::integer(value);
        else if (original.type() != value.type()) throw std::invalid_argument("Setting type");
        next[key] = value;
    }
    auto prefs = next.get<Settings>();
    if ((prefs.theme != "light" && prefs.theme != "dark" && prefs.theme != "system") ||
        (prefs.graphics != "high" && prefs.graphics != "low") ||
        prefs.scale < 90 || prefs.scale > 120 || prefs.scale % 10 ||
        prefs.volume < 0 || prefs.volume > 100)
        throw std::invalid_argument("Setting range");
    return prefs;
}

int checkedSpeed(const json& value) {
    int speed = codec::integer(value, 1, 4);
    if (speed == 3) throw std::invalid_argument("Unsupported speed");
    return speed;
}

std::uint32_t seed() {
    return static_cast<std::uint32_t>(steady_clock::now().time_since_epoch().count()) | 1u;
}

struct Snapshot {
    Settings settings;
    int speed = 1;
    nanoseconds phase{};
    bool ready = true;
};

json summary(const GameState& state) {
    return {{"shift", state.shift}, {"tick", state.tick}, {"cash", state.cash}};
}

// The autosave and the manual bookmark each have their own recovery file.
// No state is installed until both the envelope and the game have validated.
class Slot {
public:
    explicit Slot(SaveFile path) : file(std::move(path)) {}

    bool read(Game& game, Snapshot& result, bool manual) {
        damaged = false;
        for (bool backup : {false, true}) {
            try {
                auto bytes = file.enabled() ? file.read(backup) : memory;
                if (!bytes) continue;
                auto data = codec::parse(*bytes);
                const auto& version = data.at("version");
                if (version.is_number_unsigned() && version.get<std::uint64_t>() > kSaveVersion) {
                    // A downgrade must never overwrite a newer game's files.
                    if (redirected) {
                        readOnly = true;
                        return false;
                    }
                    redirected = true;
                    file = file.sibling(".v2");
                    return read(game, result, manual);
                }
                const int format = codec::integer(version, 1, kSaveVersion);
                if (format >= 2) {
                    const auto tag = data.at("checksum");
                    data.erase("checksum");
                    if (!tag.is_number_unsigned() || tag.get<std::uint64_t>() != codec::checksum(data))
                        throw std::invalid_argument("Damaged save");
                }
                Snapshot candidate;
                candidate.settings = patchSettings({}, data.at("settings"));
                if (format == 1) {
                    // The initial format only stored preferences.
                    if (manual || data.contains("game")) throw std::invalid_argument("Legacy save");
                } else {
                    candidate.speed = checkedSpeed(data.at("speed"));
                    candidate.phase = nanoseconds(codec::integer(data.at("phase"), 0, 999999999));
                    candidate.ready = data.at("ready").get<bool>();
                    auto state = codec::decode(data.at("game"));
                    if ((candidate.ready && (state.tick || state.closing || state.done)) ||
                        !game.restore(std::move(state)))
                        throw std::invalid_argument("Inconsistent game");
                }
                result = std::move(candidate);
                recovered = backup;
                damaged = false;
                return true;
            } catch (const std::exception&) {
                damaged = true;
            }
        }
        return false;
    }

    bool write(const GameState& state, const Snapshot& meta) {
        if (readOnly) return false;
        try {
            json data{{"version", kSaveVersion}, {"settings", meta.settings},
                      {"speed", meta.speed}, {"ready", meta.ready},
                      {"phase", meta.phase.count()}, {"game", state}};
            data["checksum"] = codec::checksum(data);
            if (file.enabled()) file.write(data.dump(), recovered || damaged);
            else memory = data.dump();
            recovered = damaged = false;
            return true;
        } catch (const std::exception&) {
            return false;
        }
    }

    std::string warning(bool manual) const {
        if (readOnly) return "Версия сохранения новее игры. Запись в этот слот отключена.";
        if (damaged) return manual ? "Не удалось прочитать ручное сохранение."
                                   : "Не удалось прочитать автосохранение. Запущена новая игра.";
        if (recovered) return manual ? "Ручной слот восстановлен из резервной копии."
                                     : "Игра восстановлена из резервной копии.";
        if (redirected) return "Найдено сохранение новой версии. Текущая игра записывается отдельно.";
        return {};
    }

    bool persistent() const { return file.enabled() && !readOnly; }
    bool needsRepair() const { return recovered && persistent(); }

private:
    SaveFile file;
    std::optional<std::string> memory; // ephemeral server sessions (--no-save)
    bool recovered = false, damaged = false, redirected = false, readOnly = false;
};

enum class Mode { Ready, Running, Paused, Prompt };
} // namespace

struct Session::Impl {
    std::mutex guard;
    City city;
    Game game;
    Slot autosave, manual;
    Snapshot meta;
    Mode mode = Mode::Ready;
    json manualInfo = nullptr;
    Now now;
    steady_clock::time_point last{};
    int checkpointTick = 0;
    bool dirty = false, writeError = false;

    Impl(const std::filesystem::path& assets, const SaveFile& save, Now clock)
        : city(assets), game(city, seed()), autosave(save), manual(save.sibling(".manual")),
          now(std::move(clock)) {
        if (autosave.read(game, meta, false)) {
            mode = meta.ready ? Mode::Ready : Mode::Paused;
            checkpointTick = game.state().tick;
            dirty = autosave.needsRepair();
        }
        Game preview(city);
        Snapshot ignored;
        if (manual.read(preview, ignored, true)) manualInfo = summary(preview.state());
        last = now();
    }

    ~Impl() { persist(); }

    void persist() {
        if (!dirty) return;
        meta.ready = mode == Mode::Ready;
        writeError = autosave.persistent() && !autosave.write(game.state(), meta);
        if (!writeError) {
            checkpointTick = game.state().tick;
            dirty = false;
        }
    }

    static bool hasQuestion(const Game& source) {
        const auto& orders = source.state().orders;
        return std::any_of(orders.begin(), orders.end(),
                           [](const Order& order) { return order.decisionDue >= 0; });
    }

    // Rebuild each stage independently. Replaying a choice or backing up in
    // the lesson must not advance the live clock, consume its RNG or save.
    json practice(const json& cmd) const {
        if (mode == Mode::Running)
            return {{"ok", false}, {"error", "Поставьте смену на паузу перед тренировкой."}};
        const auto stage = cmd.at("stage").get<std::string>();
        const bool dialogue = stage == "question" || stage == "answer";
        if (!dialogue && stage != "order" && stage != "assigned")
            return {{"ok", false}, {"error", "Неизвестный шаг тренировки."}};
        for (const auto& [key, value] : cmd.items()) {
            if (key != "op" && key != "stage" && key != "_seq" && !(stage == "answer" && key == "choice"))
                throw std::invalid_argument("Unexpected practice argument");
        }
        const int choice = stage == "answer" ? codec::integer(cmd.at("choice"), 0, 2) : -1;

        constexpr int maxOrder = 1048, nova = 1;
        Game lesson(city, 1048u);
        if (stage != "order") {
            const auto error = lesson.assign(maxOrder, nova);
            if (!error.empty()) return {{"ok", false}, {"error", error}};
        }
        if (dialogue) {
            // Only Max has a car. Stop at his actual first question, before
            // the autonomous driver can decide on his behalf.
            for (int i = 0; i < 80 && !hasQuestion(lesson) && !lesson.state().done; ++i)
                lesson.step();
            if (!hasQuestion(lesson))
                return {{"ok", false}, {"error", "Не удалось открыть тренировочный диалог."}};
            if (stage == "answer") {
                const auto error = lesson.reply(maxOrder, choice);
                if (!error.empty()) return {{"ok", false}, {"error", error}};
            }
        }
        return {{"ok", true}, {"practice", stage}, {"warning", ""}, {"settings", meta.settings},
                {"playing", false}, {"speed", dialogue ? 4 : 1}, {"manual", nullptr},
                {"persistent", autosave.persistent() && !writeError},
                {"awaitingReply", stage == "question"}, {"nextTickMs", 0},
                {"game", lesson.state()}, {"detail", detail(lesson)}};
    }

    // Only the monotonic clock can advance a shift. Clamp a long sleep or a
    // delayed WebKit message and never fast-forward through a new question.
    void advance() {
        auto current = now();
        auto elapsed = duration_cast<nanoseconds>(current - last);
        last = current;
        if (mode != Mode::Running || elapsed <= 0ns) return;
        meta.phase += std::min(elapsed, nanoseconds(2s)) * meta.speed;
        dirty = true;
        const auto& state = game.state();
        const int before = state.nextEntry;
        while (meta.phase >= 1s) {
            meta.phase -= 1s;
            const int incidents = state.report.incidents;
            game.step();
            if (state.done) mode = Mode::Paused;
            else if (meta.settings.pauseOnMessage && state.report.incidents > incidents && hasQuestion(game))
                mode = Mode::Prompt;
            if (mode != Mode::Running) {
                meta.phase = 0ns;
                break;
            }
        }
        if (state.nextEntry != before || state.tick - checkpointTick >= 10 ||
            mode != Mode::Running) persist();
    }

    std::string dispatch(const std::string& op, const json& cmd) {
        auto id = [&](const char* key) { return codec::integer(cmd.at(key), 1); };
        if (op == "assign") return game.assign(id("order"), id("car"));
        if (op == "cancel") return game.cancel(id("order"));
        if (op == "reply") return game.reply(id("order"), codec::integer(cmd.at("choice"), 0, 2));
        if (op == "service") return game.service(id("car"),
            static_cast<Service>(codec::integer(cmd.at("kind"), 0, ServiceCount - 1)));
        if (op == "upgrade") return game.upgrade(id("car"),
            static_cast<Upgrade>(codec::integer(cmd.at("kind"), 0, UpgradeCount - 1)));
        if (op == "purchase") return game.purchase(codec::integer(cmd.at("model"), 0, kModelCount - 1));
        if (op == "closeShift") return game.closeShift();
        if (op == "nextShift") return game.nextShift();
        return "Неизвестная команда.";
    }

    std::string apply(const std::string& op, const json& cmd) {
        if (op == "state" || op == "tick") return {};
        if (op == "init") {
            if (mode == Mode::Running) {
                mode = Mode::Paused;
                persist();
            }
            return {};
        }
        if (op == "save") {
            meta.ready = mode == Mode::Ready;
            if (!manual.write(game.state(), meta)) return "Не удалось записать ручное сохранение.";
            manualInfo = summary(game.state());
        } else if (op == "load") {
            Snapshot checkpoint;
            if (!manual.read(game, checkpoint, true)) {
                manualInfo = nullptr;
                return "Нет доступной ручной копии. Текущая игра не изменена.";
            }
            // Appearance and sound belong to the user, not to the playthrough.
            checkpoint.settings = meta.settings;
            meta = std::move(checkpoint);
            mode = meta.ready ? Mode::Ready : Mode::Paused;
            manualInfo = summary(game.state());
        } else if (op == "settings") {
            meta.settings = patchSettings(meta.settings, cmd.at("values"));
        } else if (op == "speed") {
            meta.speed = checkedSpeed(cmd.at("speed"));
        } else if (op == "play") {
            if (game.state().done) return "Смена завершена.";
            mode = Mode::Running;
        } else if (op == "pause") {
            mode = Mode::Paused;
        } else if (op == "new") {
            game.newGame(seed());
            mode = Mode::Ready;
            meta.phase = 0ns;
        } else {
            auto error = dispatch(op, cmd);
            if (!error.empty()) return error;
            if (op == "nextShift") {
                mode = Mode::Ready;
                meta.phase = 0ns;
            } else if (game.state().done) mode = Mode::Paused;
            else if (mode == Mode::Ready && (op == "assign" || op == "service"))
                mode = Mode::Running;
            else if (mode == Mode::Prompt && !hasQuestion(game))
                mode = Mode::Running;
        }
        dirty = true;
        persist();
        return {};
    }

    json command(const json& cmd) {
        const auto op = cmd.at("op").get<std::string>();
        if (op == "practice") return practice(cmd);
        advance();
        const auto error = apply(op, cmd);
        auto warning = autosave.warning(false);
        if (warning.empty()) warning = manual.warning(true);
        if (writeError) warning = "Автосохранение недоступно. Проверьте права на запись и свободное место.";
        const bool running = mode == Mode::Running;
        const auto nextTick = running ?
            std::max<std::int64_t>(1, ceil<milliseconds>((1s - meta.phase) / meta.speed).count()) : 0;
        json response{{"ok", error.empty()}, {"warning", warning}, {"settings", meta.settings},
                      {"playing", running}, {"speed", meta.speed}, {"manual", manualInfo},
                      {"persistent", autosave.persistent() && !writeError},
                      {"awaitingReply", mode == Mode::Prompt},
                      {"nextTickMs", nextTick}, {"game", game.state()}, {"detail", detail(game)}};
        if (op == "init") response["catalog"] = catalog(game);
        if (!error.empty()) response["error"] = error;
        return response;
    }
};

Session::Session(std::filesystem::path assets, std::filesystem::path save)
    : Session(std::move(assets), std::move(save), &std::chrono::steady_clock::now) {}

Session::Session(std::filesystem::path assets, std::filesystem::path save, Now now)
    : impl_(std::make_unique<Impl>(assets, SaveFile(std::move(save)), std::move(now))) {}

Session::~Session() = default;

std::string Session::request(std::string_view command) {
    std::lock_guard<std::mutex> lock(impl_->guard);
    // Echo a WebKit correlation ID on success *and* on validation errors.
    // The transport identifier is never written to a save or used by Game.
    int sequence = 0;
    auto reply = [&](json response) {
        if (sequence) response["_seq"] = sequence;
        return response.dump();
    };
    try {
        if (command.size() > 4096) throw std::invalid_argument("Size");
        const auto input = codec::parse(command);
        if (input.contains("_seq")) sequence = codec::integer(input.at("_seq"), 1);
        return reply(impl_->command(input));
    } catch (const std::exception&) {
        return reply({{"ok", false}, {"error", "Некорректная команда."}});
    }
}
} // namespace orbit
