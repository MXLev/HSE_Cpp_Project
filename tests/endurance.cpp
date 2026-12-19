// Optional long run through the same JSON API as the window. Only the clock
// is simulated. Both save slots and the real session destructor are exercised.
#include "game.hpp"
#include "session.hpp"
#include <json.hpp>

#include <algorithm>
#include <chrono>
#include <filesystem>
#include <iostream>
#include <memory>
#include <stdexcept>
#include <string>
#include <utility>

namespace {
namespace fs = std::filesystem;
using namespace std::chrono;
using json = nlohmann::json;

struct TemporaryProfile {
    const fs::path directory = fs::temp_directory_path() /
        ("orbit-endurance-" + std::to_string(steady_clock::now().time_since_epoch().count()));
    TemporaryProfile() {
        if (!fs::create_directory(directory)) throw std::runtime_error("Cannot create test profile");
    }
    ~TemporaryProfile() {
        std::error_code ec;
        fs::remove_all(directory, ec);
    }
};

// A simple dispatch policy. Read only information available in the interface.
std::pair<int, int> bestMatch(const json& view) {
    std::pair<int, int> best{};
    int high = -100000;
    for (const auto& order : view.at("game").at("orders")) {
        if (order.at("car") != 0) continue;
        const int id = order.at("id");
        const auto& quotes = view.at("detail").at("orders").at(std::to_string(id)).at("quotes");
        for (const auto& [key, quote] : quotes.items()) {
            if (quote.at("error") != "") continue;
            const int score = quote.at("satisfaction").get<int>() * 6 - quote.at("pickup").get<int>();
            if (score > high) {
                best = {id, std::stoi(key)};
                high = score;
            }
        }
    }
    return best;
}

std::pair<int, int> maintenance(const json& view) {
    for (const auto& car : view.at("game").at("cars")) {
        const int id = car.at("id");
        const auto kind = car.at("status") == int(orbit::Broken) ? orbit::Repair :
            car.at("battery") < 35 ? orbit::Charge :
            car.at("health") < 65 ? orbit::Maintain :
            car.at("clean") < 70 ? orbit::Wash : orbit::ServiceCount;
        const auto& options = view.at("detail").at("cars").at(std::to_string(id)).at("service");
        if (kind != orbit::ServiceCount && options.at(int(kind)).at("error") == "") return {id, kind};
    }
    return {};
}

int nextQuestion(const json& view) {
    for (const auto& order : view.at("game").at("orders"))
        if (order.at("decisionDue") >= 0) return order.at("id");
    return 0;
}

int pickReply(const json& view, int order, int turn) {
    const auto& story = view.at("detail").at("orders").at(std::to_string(order)).at("story");
    const auto& choices = story.at("choices");
    const int count = static_cast<int>(choices.size());
    const int cash = view.at("game").at("cash");
    for (int i = 0; i < count; ++i) {
        const int index = (turn + i) % count;
        if (choices.at(index).at("effect").at("cash").get<int>() >= -cash) return index;
    }
    throw std::runtime_error("No affordable reply");
}
} // namespace

int main(int argc, char** argv) try {
    if (argc != 2 && argc != 3) throw std::runtime_error("Usage: orbit-endurance assets [shifts]");
    const int shifts = argc == 3 ? std::stoi(argv[2]) : 35;
    if (shifts < 1 || shifts > 100) throw std::runtime_error("Choose between 1 and 100 shifts");
    TemporaryProfile profile;
    const auto path = profile.directory / "game.json";
    steady_clock::time_point now{};
    auto open = [&] {
        return std::make_unique<orbit::Session>(argv[1], path, [&] { return now; });
    };
    auto session = open();
    json view;
    int commands = 0, replies = 0, rides = 0, checkpoints = 0, restarts = 0;
    std::uintmax_t largest = 0;
    auto call = [&](const char* op, json data = json::object()) {
        data["op"] = op;
        ++commands;
        view = json::parse(session->request(data.dump()));
        if (!view.at("ok").get<bool>() || view.at("warning") != "")
            throw std::runtime_error(data.dump() + " => " + view.value("error", "") + view.value("warning", ""));
        if (fs::is_regular_file(path)) largest = std::max(largest, fs::file_size(path));
    };
    auto bookmark = [&](bool restart) {
        ++checkpoints;
        call("save");
        const auto expected = view.at("game");
        auto compare = [&](const char* operation) {
            call(operation);
            if (view.at("playing") != false || view.at("game") != expected || view.at("speed") != 4)
                throw std::runtime_error(std::string("Restored state differs at ") + operation);
        };
        if (restart) {
            ++restarts;
            session.reset();
            session = open();
            compare("state");
        }
        compare("load");
    };

    call("new");
    call("speed", {{"speed", 4}});
    for (int shift = 1; shift <= shifts; ++shift) {
        if (view.at("game").at("shift") != shift) throw std::runtime_error("Wrong shift");
        if (shift > 1 && shift <= 6) call("purchase", {{"model", shift % 2 ? 1 : 3}});
        int turns = 0;
        while (view.at("game").at("done") != true) {
            if (++turns > 500) throw std::runtime_error("Stalled shift");
            if (turns % 7 == 3) bookmark(turns % 21 == 3);
            if (const int question = nextQuestion(view)) {
                const int choice = pickReply(view, question, shift + ++replies);
                call("reply", {{"order", question}, {"choice", choice}});
                continue;
            }
            if (view.at("game").at("closing") == false) {
                const auto [id, service] = maintenance(view);
                if (id) call("service", {{"car", id}, {"kind", service}});
                for (int i = 0; i < 3; ++i) {
                    const auto [order, car] = bestMatch(view);
                    if (!order) break;
                    call("assign", {{"order", order}, {"car", car}});
                }
            }
            if (view.at("playing") == false) call("play");
            now += 1950ms;
            call("tick");
        }
        bookmark(true);
        const auto& game = view.at("game");
        const auto history = static_cast<int>(game.at("history").size());
        if (history != std::min(shift - 1, orbit::kMaxHistory)) throw std::runtime_error("History drift");
        const int completed = game.at("report").at("rides");
        if (completed < 1) throw std::runtime_error("No rides");
        rides += completed;
        std::cout << "shift=" << shift << " level=" << view.at("detail").at("level")
                  << " rides=" << completed << " cash=" << game.at("cash") << " history=" << history << '\n';
        if (shift < shifts) call("nextShift");
    }
    std::cout << "commands=" << commands << " rides=" << rides << " replies=" << replies
              << " checkpoints=" << checkpoints << " restarts=" << restarts << " max_bytes=" << largest << '\n';
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
