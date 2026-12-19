#include "codec.hpp"
#include "save_file.hpp"
#include "session.hpp"

#include <array>
#include <filesystem>
#include <iostream>
#include <stdexcept>

#define CHECK(condition) do { if (!(condition)) throw std::runtime_error( \
    std::string(__FILE__) + ":" + std::to_string(__LINE__) + " " #condition); } while (false)

using json = nlohmann::json;
using namespace std::chrono;
namespace fs = std::filesystem;
using orbit::SaveFile;
using orbit::Session;

namespace {

struct Fixture {
    steady_clock::time_point now{};
    Session session;

    Fixture(const fs::path& assets, const fs::path& path = {})
        : session(assets, path, [this] { return now; }) {}

    json call(const char* op, json data = json::object(), bool expectSuccess = true) {
        data["op"] = op;
        auto response = json::parse(session.request(data.dump()));
        if (response.at("ok") != expectSuccess)
            throw std::runtime_error(data.dump() + " => " + response.value("error", "unexpected success"));
        return response;
    }

    json elapsed(milliseconds dt) {
        now += dt;
        return call("tick");
    }
};

void commands(const fs::path& assets) {
    Fixture fx(assets);
    const auto init = fx.call("init");
    CHECK(init["settings"]["theme"] == "dark");
    CHECK(init["catalog"]["people"].size() >= 4);
    CHECK(!init["persistent"].get<bool>());
    CHECK(init["manual"].is_null());
    CHECK(init["nextTickMs"] == 0);
    CHECK(!init.contains("_seq")); // the loopback HTTP client uses ordinary untagged requests
    CHECK(fx.call("state", {{"_seq", 41}})["_seq"] == 41);
    CHECK(fx.call("speed", {{"speed", 3}, {"_seq", 42}}, false)["_seq"] == 42);
    CHECK(fx.call("assign", {{"order", 1048}, {"car", 300}, {"_seq", 43}}, false)["_seq"] == 43);
    CHECK(fx.call("save", {{"_seq", 2147483647}})["_seq"] == 2147483647);
    CHECK(!fx.call("state").contains("_seq"));
    // The sequence tag must be checked before applying any game action.
    fx.call("assign", {{"order", 1048}, {"car", 1}, {"_seq", 4294967297ULL}}, false);
    CHECK(fx.elapsed(1h)["game"] == init["game"]);
    CHECK(json::parse(fx.session.request("garbage"))["ok"] == false);
    CHECK(json::parse(fx.session.request(std::string(5000, ' ')))["ok"] == false);
    CHECK(json::parse(fx.session.request(std::string(64, '[') + std::string(64, ']')))["ok"] == false);
    fx.call("unknown", {}, false);
    fx.call("speed", {{"speed", 3}}, false);
    fx.call("speed", {{"speed", 1.5}}, false);
    fx.call("assign", {{"order", 1048}, {"car", 4294967297ULL}}, false);
    fx.call("service", {{"car", 1}, {"kind", -1}}, false);
    fx.call("upgrade", {{"car", 1}, {"kind", 3}}, false);
    fx.call("purchase", {{"model", true}}, false);
    fx.call("reply", {{"order", 1048}, {"choice", 0}}, false);
    fx.call("nextShift", {}, false);
    fx.call("load");
    fx.call("settings", {{"values", {{"theme", "custom"}}}}, false);
    fx.call("settings", {{"values", {{"unknown", false}}}}, false);
    fx.call("settings", {{"values", {{"graphics", "ultra"}}}}, false);
    fx.call("settings", {{"values", {{"sound", false}, {"volume", 105}}}}, false);
    fx.call("settings", {{"values", {{"scale", 135}}}}, false);
    fx.call("settings", {{"values", {{"volume", "15"}}}}, false);
    auto state = fx.call("state");
    CHECK(state["settings"] == init["settings"]);
    CHECK(state["game"] == init["game"]);
    CHECK(!state.contains("catalog"));
    state = fx.call("settings", {{"values", {{"theme", "system"}, {"sound", false}, {"volume", 0},
                                            {"scale", 120}, {"graphics", "low"}}}});
    CHECK(state["settings"]["theme"] == "system");
    CHECK(state["settings"]["volume"] == 0);
    CHECK(state["settings"]["sound"] == false);
    CHECK(state["settings"]["scale"] == 120);
    CHECK(state["settings"]["graphics"] == "low");

    // A speed change alone does not start the game. A dispatch starts it once.
    CHECK(fx.call("speed", {{"speed", 4}})["playing"] == false);
    state = fx.call("assign", {{"order", 1048}, {"car", 1}});
    CHECK(state["playing"] == true);
    CHECK(state["nextTickMs"] == 250);
    CHECK(fx.elapsed(249ms)["nextTickMs"] == 1);
    CHECK(fx.elapsed(1ms)["game"]["tick"] == 1);
    CHECK(fx.elapsed(125ms)["nextTickMs"] == 125);
    CHECK(fx.call("speed", {{"speed", 2}})["nextTickMs"] == 250);
    CHECK(fx.elapsed(250ms)["game"]["tick"] == 2);
    fx.call("pause");
    CHECK(fx.elapsed(8h)["game"]["tick"] == 2);
    fx.call("play");
    const int tick = fx.elapsed(8h)["game"]["tick"];
    CHECK(tick > 2 && tick <= 6); // waking a machine cannot skip an entire shift

    fx.call("new");
    fx.call("pause");
    CHECK(fx.call("assign", {{"order", 1048}, {"car", 1}})["playing"] == false);
    fx.call("new");
    CHECK(fx.call("service", {{"car", 1}, {"kind", 0}})["playing"] == true);
}

void dialogueAndBookmark(const fs::path& assets) {
    Fixture fx(assets);
    auto firstQuestion = [&] {
        auto state = fx.call("assign", {{"order", 1048}, {"car", 1}});
        for (int i = 0; i < 80 && state["playing"] == true; ++i) state = fx.elapsed(2s);
        CHECK(state["awaitingReply"] == true);
        return state;
    };
    auto state = firstQuestion();
    CHECK(state["detail"]["orders"]["1048"]["story"]["choices"].size() > 1);
    CHECK(fx.elapsed(1h)["game"] == state["game"]);
    fx.call("save");
    auto answered = fx.call("reply", {{"order", 1048}, {"choice", 0}});
    CHECK(answered["playing"] == true);
    CHECK(answered["awaitingReply"] == false);
    CHECK(answered["game"]["report"]["answered"] == 1);
    CHECK(fx.call("load")["game"] == state["game"]); // memory-only manual slot
    CHECK(fx.call("reply", {{"order", 1048}, {"choice", 0}})["playing"] == false);
    // Reloading starts paused. The same choice replays the same effects.
    CHECK(fx.call("state")["game"] == answered["game"]);
    fx.call("new");
    firstQuestion();
    CHECK(fx.call("pause")["awaitingReply"] == false);
    CHECK(fx.call("reply", {{"order", 1048}, {"choice", 0}})["playing"] == false);
    fx.call("new");
    fx.call("settings", {{"values", {{"pauseOnMessage", false}}}});
    fx.call("assign", {{"order", 1048}, {"car", 1}});
    for (int i = 0; i < 60; ++i) state = fx.elapsed(2s);
    CHECK(state["game"]["tick"] == 120);
    CHECK(state["game"]["report"]["answered"] == 0);
    CHECK(state["game"]["report"]["incidents"] >= 1);
    CHECK(state["game"]["report"]["rides"] == 1);
}

void practice(const fs::path& assets, const fs::path& path) {
    const SaveFile file(path), manual = file.sibling(".manual");
    const auto files = [&] {
        return std::array{file.read(false), file.read(true), manual.read(false), manual.read(true)};
    };
    Fixture fx(assets, path);
    auto reject = [&](json args) {
        args["_seq"] = 801;
        const auto error = fx.call("practice", args, false);
        CHECK(error.at("_seq") == 801 && !error.at("error").empty());
    };
    const auto fresh = fx.call("state");
    reject(json::object());
    reject({{"stage", 1}});
    reject({{"stage", "unknown"}});
    reject({{"stage", "order"}, {"car", 2}});
    reject({{"stage", "question"}, {"choice", 0}});
    reject({{"stage", "answer"}});
    for (const auto& value : json::array({nullptr, true, -1, 3, 0.1, "1", 4294967297ULL}))
        reject({{"stage", "answer"}, {"choice", value}});
    CHECK(fx.call("practice", {{"stage", "question"}, {"_seq", 802}})["_seq"] == 802);
    CHECK(fx.call("state") == fresh);
    CHECK(!file.read(false) && !manual.read(false));

    fx.call("settings", {{"values", {{"theme", "light"}, {"sound", false}}}});
    fx.call("speed", {{"speed", 2}});
    fx.call("save");
    CHECK(fx.call("assign", {{"order", 1048}, {"car", 1}})["playing"] == true);
    const auto runningFiles = files();
    fx.now += 5s;
    reject({{"stage", "order"}});
    CHECK(files() == runningFiles);
    // A denied lesson does not sample the clock. Only the next tick can
    // consume one clamped interval (2 real seconds at double speed).
    CHECK(fx.elapsed(5s)["game"]["tick"] == 4);
    fx.elapsed(125ms);
    const auto bookmark = fx.call("save");
    fx.elapsed(500ms);
    const auto live = fx.call("pause");
    const auto before = files();
    fx.now += 1h;

    const auto lesson = [&](const char* stage, int choice = -1) {
        json args{{"stage", stage}};
        if (choice >= 0) args["choice"] = choice;
        auto packet = fx.call("practice", args);
        CHECK(packet["practice"] == stage && packet["warning"] == "");
        CHECK(!packet.contains("catalog") && packet.at("manual").is_null());
        CHECK(packet["settings"] == live["settings"] && packet["persistent"] == true);
        CHECK(packet["playing"] == false && packet["nextTickMs"] == 0);
        CHECK(packet["awaitingReply"] == (packet["practice"] == "question"));
        CHECK(packet["speed"] == (packet["game"]["tick"] == 0 ? 1 : 4));
        return packet;
    };
    const orbit::City city(assets);
    orbit::Game expected(city, 1048u);
    CHECK(lesson("order")["game"] == json(expected.state()));
    CHECK(expected.assign(1048, 1).empty());
    CHECK(lesson("assigned")["game"] == json(expected.state()));
    const int incident = expected.state().orders.front().incidentAt;
    CHECK(incident > 0 && incident < 80);
    for (int i = 0; i < incident; ++i) expected.step();
    const auto question = lesson("question");
    CHECK(question["game"] == json(expected.state()));
    const auto& choices = question["detail"]["orders"]["1048"]["story"]["choices"];
    CHECK(choices.size() == 3);
    for (int choice : {2, 0, 1}) {
        auto answered = expected;
        CHECK(answered.reply(1048, choice).empty());
        const auto packet = lesson("answer", choice);
        CHECK(packet["game"] == json(answered.state()));
        CHECK(packet["game"]["log"].back()["type"] == 4);
        CHECK(packet["game"]["log"].back()["title"] == choices[choice]["label"]);
        CHECK(lesson("question") == question);
    }
    CHECK(fx.call("state") == live);
    CHECK(files() == before);
    CHECK(Fixture(assets, path).call("state") == live);
    CHECK(fx.call("play")["nextTickMs"] == 375);
    auto prompt = fx.call("state");
    for (int i = 0; i < 80 && prompt["playing"] == true; ++i) prompt = fx.elapsed(1s);
    CHECK(prompt["awaitingReply"] == true);
    CHECK(lesson("answer", 1)["awaitingReply"] == false);
    CHECK(fx.call("state") == prompt);
    CHECK(fx.call("reply", {{"order", 1048}, {"choice", 0}})["playing"] == true);
    fx.call("new");
    const auto closed = fx.call("closeShift");
    CHECK(closed["game"]["done"] == true);
    CHECK(lesson("question") == question);
    CHECK(fx.call("state") == closed);
    CHECK(fx.call("load")["game"] == bookmark["game"]);
}

void persistence(const fs::path& assets, const fs::path& path) {
    json saved, expected;
    {
        Fixture fresh(assets, path);
        fresh.call("load", {}, false);
        expected = fresh.call("save", {{"_seq", 7}});
        CHECK(expected["_seq"] == 7);
        CHECK(!json::parse(*SaveFile(path).read(false)).contains("_seq"));
        CHECK(!json::parse(*SaveFile(path).sibling(".manual").read(false)).contains("_seq"));
    }
    {
        Fixture fx(assets, path);
        CHECK(fx.call("state")["game"] == expected["game"]);
        fx.call("speed", {{"speed", 2}});
        fx.call("assign", {{"order", 1048}, {"car", 1}});
        fx.elapsed(750ms);
        saved = fx.call("save");
        CHECK(saved["persistent"] == true);
        CHECK(saved["manual"]["tick"] == 1);
        CHECK(saved["nextTickMs"] == 250);
        fx.call("settings", {{"values", {{"theme", "light"}}}});
        fx.call("speed", {{"speed", 1}});
        expected = fx.elapsed(500ms); // pending changes are flushed at destruction
        CHECK(expected["game"]["tick"] == 2);
    }
    {
        Fixture fx(assets, path);
        auto state = fx.call("init");
        CHECK(state["warning"] == "");
        CHECK(state["playing"] == false);
        CHECK(state["game"] == expected["game"]);
        CHECK(state["speed"] == 1);
        CHECK(state["manual"] == saved["manual"]);
        state = fx.call("load");
        CHECK(state["settings"]["theme"] == "light");
        CHECK(state["speed"] == 2);
        CHECK(state["game"] == saved["game"]);
        CHECK(fx.call("play")["nextTickMs"] == 250);
        fx.call("new");
        CHECK(fx.call("load")["game"] == saved["game"]);
        fx.call("new");
        state = fx.call("closeShift");
        CHECK(state["game"]["done"] == true);
        CHECK(state["playing"] == false);
        fx.call("play", {}, false);
        expected = fx.call("nextShift");
        CHECK(expected["game"]["shift"] == 2);
        CHECK(expected["game"]["history"].size() == 1);
    }
    Fixture restored(assets, path);
    CHECK(restored.call("init")["game"] == expected["game"]);
}

void damagedFiles(const fs::path& assets, const fs::path& path) {
    SaveFile file(path);
    {
        Fixture fx(assets, path);
        fx.call("settings", {{"values", {{"theme", "light"}}}});
        fx.call("settings", {{"values", {{"sound", false}}}});
    }
    const auto backup = file.read(true);
    CHECK(backup);
    auto original = json::parse(*file.read(false));
    auto damaged = original;
    auto recover = [&](const std::string& bytes) {
        file.write(bytes, true);
        Fixture fx(assets, path);
        auto state = fx.call("state");
        CHECK(state["settings"]["theme"] == "light");
        CHECK(state["settings"]["sound"] == true);
        CHECK(state["warning"] != "");
        fx.call("settings", {{"values", {{"theme", "system"}}}});
        CHECK(file.read(true) == backup); // bad primary never displaced good backup
        damaged = original;
    };
    auto rejectMalformedState = [&] {
        // Even a file with a valid checksum must pass structural and semantic checks.
        damaged.erase("checksum");
        damaged["checksum"] = orbit::codec::checksum(damaged);
        recover(damaged.dump());
    };
    recover("{malformed");
    damaged["settings"]["volume"] = 33; // structurally valid but checksum no longer matches
    recover(damaged.dump());
    damaged["game"]["cars"][0]["status"] = 8;
    rejectMalformedState();
    damaged["game"]["cars"][0]["upgrades"].push_back(0);
    rejectMalformedState();
    damaged["game"]["cars"][0]["order"] = 123456;
    rejectMalformedState();
    damaged["game"]["tick"] = 0x100000005ULL;
    rejectMalformedState();
    damaged["game"]["cash"] = 10.1;
    rejectMalformedState();
    damaged["game"]["orders"][0]["tier"] = -1;
    rejectMalformedState();
    damaged["game"]["orders"][0].erase("context");
    rejectMalformedState();

    SaveFile manual = file.sibling(".manual");
    {
        Fixture fx(assets, path);
        fx.call("save");
        fx.call("assign", {{"order", 1048}, {"car", 1}});
        fx.call("save");
        manual.write("damaged", true);
        auto restored = fx.call("load");
        CHECK(restored["warning"] != "");
        CHECK(restored["game"]["orders"][0]["car"] == 0);
    }
    {
        // A downgraded binary cannot silently overwrite a newer save.
        const std::string future = R"({"version":999,"content":"future"})";
        file.write(future, true);
        Fixture fx(assets, path);
        CHECK(fx.call("init")["warning"] != "");
        fx.call("settings", {{"values", {{"volume", 77}}}});
        CHECK(*file.read(false) == future);
    }
    {
        Fixture fx(assets, path);
        CHECK(fx.call("state")["settings"]["volume"] == 77);
    }
    {
        file.write(R"({"version":1,"settings":{"theme":"light","motion":false}})", true);
        Fixture fx(assets, path);
        auto state = fx.call("init");
        CHECK(state["settings"]["theme"] == "light");
        CHECK(state["settings"]["motion"] == false);
        CHECK(state["settings"]["scale"] == 100);
        CHECK(state["game"]["shift"] == 1);
    }
}

void fullFleet(const fs::path& assets, const fs::path& path) {
    // Generate a crowded but consistent shift through the real order code.
    // Duplicate archetypes simulate more people than the normal queue allows.
    orbit::City city(assets);
    orbit::Game game(city, 0xdeadbeefu);
    auto state = game.state();
    const auto car = state.cars.front();
    const auto order = state.orders.front();
    state.cars.assign(orbit::kMaxCars, car);
    state.orders.assign(orbit::kMaxCars, order);
    for (int i = 0; i < orbit::kMaxCars; ++i) {
        state.cars[i].id = i + 1;
        state.orders[i].id = order.id + i;
    }
    state.nextOrder = order.id + orbit::kMaxCars;
    CHECK(game.restore(std::move(state)));
    for (int i = 0; i < orbit::kMaxCars; ++i)
        CHECK(game.assign(order.id + i, i + 1).empty());
    // The usual scheduler deliberately staggers incidents. Synchronise them
    // here to test a burst in one real dispatch tick, not the normal pacing.
    state = game.state();
    const auto incident = state.orders.front().pickup + 1;
    for (auto& ride : state.orders) ride.incidentAt = incident;
    state.nextSpawn = orbit::kShiftTicks;
    CHECK(game.restore(std::move(state)));
    CHECK(incident > 0 && incident < 80);
    while (game.state().tick + 1 < incident) game.step();
    const auto before = game.state();
    game.step();
    CHECK(game.state().report.incidents == orbit::kMaxCars);

    SaveFile file(path);
    {
        Fixture fx(assets, path);
        fx.call("pause");
    }
    auto payload = json::parse(*file.read(false));
    payload.erase("checksum");
    payload["game"] = before;
    payload["checksum"] = orbit::codec::checksum(payload);
    // Key order and whitespace must not affect the checksum.
    nlohmann::ordered_json reordered;
    for (auto it = payload.rbegin(); it != payload.rend(); ++it) reordered[it.key()] = it.value();
    file.write(reordered.dump(2), true);
    {
        Fixture fx(assets, path);
        fx.call("play");
        CHECK(fx.elapsed(2s)["awaitingReply"] == true);
        const auto snapshot = fx.call("save");
        CHECK(snapshot["game"] == json(game.state()));
        CHECK(snapshot["warning"] == "");
        CHECK(snapshot["playing"] == false);
        CHECK(snapshot["detail"]["orders"].size() == orbit::kMaxCars);
        // Resolving one question must not restart time while 99 remain.
        auto partial = fx.call("reply", {{"order", order.id}, {"choice", 0}});
        CHECK(partial["playing"] == false);
        CHECK(partial["awaitingReply"] == true);
    }
    Fixture second(assets, path);
    const auto restored = second.call("load");
    CHECK(restored["game"] == json(game.state()));
    const auto bytes = file.sibling(".manual").read(false);
    CHECK(bytes && bytes->size() < 2 * 1024 * 1024);
    std::cout << "100 cars, 100 simultaneous questions, " << bytes->size() << " save bytes.\n";
}

void writeFailure(const fs::path& assets, const fs::path& directory) {
    // A regular file in place of a directory fails even when tests run as root.
    SaveFile(directory).write("occupied");
    Fixture fx(assets, directory / "game.json");
    auto before = fx.call("settings", {{"values", {{"theme", "light"}}}});
    CHECK(before["warning"] != "");
    fx.call("save", {}, false);
    CHECK(fx.call("state")["game"] == before["game"]);
    CHECK(*SaveFile(directory).read(false) == "occupied");
}
} // namespace

int main(int argc, char** argv) try {
    CHECK(argc == 2);
    const auto scratch = fs::temp_directory_path() / ("orbit-test-" +
        std::to_string(steady_clock::now().time_since_epoch().count()));
    commands(argv[1]);
    dialogueAndBookmark(argv[1]);
    practice(argv[1], scratch / "practice.json");
    persistence(argv[1], scratch / "game.json");
    damagedFiles(argv[1], scratch / "backup.json");
    fullFleet(argv[1], scratch / "full.json");
    writeFailure(argv[1], scratch / "not-a-directory");
    fs::remove_all(scratch);
    std::cout << "Commands, timing, dialogue, practice, recovery and replay passed.\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
