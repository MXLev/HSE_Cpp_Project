#include "codec.hpp"
#include "game.hpp"
#include "presentation.hpp"
#include "session.hpp"

#include <algorithm>
#include <chrono>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <numeric>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

#if defined(__APPLE__)
#include <sys/resource.h>
#endif

namespace {
using namespace orbit;
using Clock = std::chrono::steady_clock;

struct Timings {
    std::vector<double> samples;
    void add(Clock::time_point start) {
        const auto elapsed = std::chrono::duration<double, std::micro>(Clock::now() - start);
        samples.push_back(elapsed.count());
    }
    void print(const char* label) {
        if (samples.empty()) throw std::runtime_error("No benchmark samples");
        std::sort(samples.begin(), samples.end());
        const double mean = std::accumulate(samples.begin(), samples.end(), 0.0) /
                            static_cast<double>(samples.size());
        const auto p95 = (samples.size() * 95 + 99) / 100 - 1;
        std::cout << label << " (us, n=" << samples.size() << ") mean=" << mean
                  << " p95=" << samples[p95] << " max=" << samples.back() << '\n';
    }
};

void expect(bool success, const char* message) {
    if (!success) throw std::runtime_error(message);
}

// Synthetic rush: repeat the same route and passenger archetype under unique
// IDs. Normal play never duplicates a passenger. Synchronise questions to make
// the most expensive events (including the AI replies) hit the very same tick.
GameState stressFixture(const City& city) {
    Game g(city, 8675309);
    auto seed = g.state();
    const auto car = seed.cars.front();
    const auto order = seed.orders.front();
    seed.orders.clear();
    seed.cars.clear();
    for (int i = 0; i < kMaxCars; ++i) {
        seed.cars.push_back(car);
        seed.cars.back().id = i + 1;
        seed.orders.push_back(order);
        seed.orders.back().id = order.id + i;
    }
    seed.nextOrder = order.id + kMaxCars;
    return seed;
}

void snapshot(Timings& times, const Game& game) {
    const auto start = Clock::now();
    const auto data = codec::Json{{"game", game.state()}, {"detail", detail(game)}}.dump();
    times.add(start);
    expect(!data.empty(), "Snapshot failed");
}

void runLoad(const City& city) {
    const auto initial = stressFixture(city);
    Game g(city);
    Timings batch, ticks, questions, dispatchFrame, questionsFrame;
    auto showroom = initial;
    showroom.orders.resize(9);
    expect(g.restore(std::move(showroom)), "Invalid dispatch fixture");
    for (int i = 0; i < 30; ++i) snapshot(dispatchFrame, g);
    int peakPending = 0;
    for (int iteration = 0; iteration < 100; ++iteration) {
        expect(g.restore(initial), "Invalid fixture");
        auto start = Clock::now();
        for (const auto& o : g.state().orders)
            expect(g.assign(o.id, o.id - initial.orders.front().id + 1).empty(), "Assignment failed");
        batch.add(start);

        auto rush = g.state();
        for (auto& o : rush.orders) o.incidentAt = o.pickup + 1;
        expect(g.restore(std::move(rush)), "Invalid schedule");
        expect(g.closeShift().empty(), "Cannot close shift");
        const auto& s = g.state();
        while (!s.done && s.tick < 2 * kShiftTicks) {
            const int previous = s.report.incidents;
            start = Clock::now();
            g.step();
            ticks.add(start);
            if (s.report.incidents > previous) {
                questions.samples.push_back(ticks.samples.back());
                if (iteration < 30 && previous == 0) snapshot(questionsFrame, g);
                const auto pending = std::count_if(s.orders.begin(), s.orders.end(), [](const Order& o) {
                    return o.decisionDue >= 0;
                });
                peakPending = std::max(peakPending, static_cast<int>(pending));
            }
        }
        expect(s.done && s.report.rides == kMaxCars && s.report.cancelled == 0, "Incomplete batch");
        expect(s.report.incidents >= kMaxCars && s.report.answered == 0, "Autonomous reply error");
        expect(g.restore(s), "Cannot restore the report");
    }
    expect(peakPending == kMaxCars, "Insufficient simultaneous incidents");
    std::cout << "Cars=" << kMaxCars << " peak_pending=" << peakPending << " delivered=" << 100 * kMaxCars << '\n';
    batch.print("Dispatch 100 rides");
    ticks.print("Simulation tick");
    questions.print("Simultaneous questions tick");
    dispatchFrame.print("State + 900 vehicle quotes JSON");
    questionsFrame.print("State + 100 questions JSON");
}

double peakMegabytes() {
#if defined(__linux__)
    // getrusage(RUSAGE_SELF) can keep the peak of the launcher across exec.
    // VmHWM describes just this executable's resident high water mark.
    std::ifstream status("/proc/self/status");
    for (std::string line; std::getline(status, line);) {
        if (line.rfind("VmHWM:", 0) == 0) return std::stod(line.substr(6)) / 1024.0;
    }
#elif defined(__APPLE__)
    struct rusage usage{};
    if (getrusage(RUSAGE_SELF, &usage) == 0)
        return static_cast<double>(usage.ru_maxrss) / (1024.0 * 1024.0);
#endif
    return 0;
}
} // namespace

int main(int argc, char** argv) try {
    if (argc != 2) throw std::invalid_argument("Usage: orbit-benchmark /path/to/assets");
    std::cout << std::fixed << std::setprecision(2);
    Timings init, state;
    for (int i = 0; i < 10; ++i) {
        auto start = Clock::now();
        orbit::Session session(argv[1], {});
        const auto first = session.request(R"({"op":"init"})");
        init.add(start);
        expect(first.find(R"("ok":true)") != std::string::npos, "Initialization failed");
        for (int j = 0; j < 20; ++j) {
            start = Clock::now();
            const auto response = session.request(R"({"op":"state"})");
            state.add(start);
            expect(response.find(R"("ok":true)") != std::string::npos, "Snapshot failed");
        }
    }
    init.print("C++ session + city + initial JSON");
    state.print("C++ current state JSON");
    runLoad(orbit::City(argv[1]));
    if (const auto rss = peakMegabytes(); rss > 0) std::cout << "C++ benchmark peak RSS (MiB): " << rss << '\n';
    std::cout << "This headless benchmark excludes the window, WebKit and the display renderer.\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
