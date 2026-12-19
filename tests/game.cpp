#include "game.hpp"

#include <algorithm>
#include <array>
#include <iostream>
#include <limits>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
using namespace orbit;

#define CHECK(expression) do { if (!(expression)) throw std::runtime_error( \
    std::string(__FILE__) + ":" + std::to_string(__LINE__) + " " #expression); } while (false)

void success(const std::string& error) {
    if (!error.empty()) throw std::runtime_error(error);
}

const Order& order(const Game& game, int id) {
    const auto& orders = game.state().orders;
    auto it = std::find_if(orders.begin(), orders.end(), [id](const Order& o) { return o.id == id; });
    CHECK(it != orders.end());
    return *it;
}

template <class Predicate>
void runUntil(Game& g, Predicate finished) {
    for (int i = 0; i <= 2 * kShiftTicks && !finished(); ++i) g.step();
    CHECK(finished());
}

void finish(Game& g) {
    runUntil(g, [&] { return g.state().done; });
    CHECK(g.state().closing && g.state().orders.empty());
    const int tick = g.state().tick;
    g.step();
    CHECK(g.state().tick == tick);
    CHECK(g.restore(g.state()));
}

void dispatch(const City& city) {
    Game g(city, 64);
    const auto& s = g.state();
    CHECK(s.orders.size() == 4 && s.cars.size() == 6);
    CHECK(!g.nextShift().empty());
    const auto& o = s.orders.front();
    const auto q = g.quote(o, s.cars.front());
    CHECK(q.error.empty() && q.risks.empty() && q.satisfaction == 100);
    CHECK(q.pickup == city.route(s.cars[0].place, o.from).minutes * 2);
    CHECK(q.ride == city.route(o.from, o.to).minutes * 2);
    CHECK(g.quote(o, s.cars[1]).satisfaction < q.satisfaction);
    const auto& vip = order(g, 1050);
    CHECK(vip.tier == Business);
    const auto downgrade = g.quote(vip, s.cars[3]);
    CHECK(downgrade.error.empty() && !downgrade.risks.empty());
    CHECK(downgrade.satisfaction < g.quote(vip, s.cars[5]).satisfaction);
    CHECK(g.maxPayout(vip, s.cars[3]) < vip.price);
    auto dirty = s.cars[5];
    dirty.clean = 25;
    CHECK(g.quote(vip, dirty).satisfaction < g.quote(vip, s.cars[5]).satisfaction);

    const int originalBattery = s.cars[0].battery;
    const int opening = s.cash;
    success(g.assign(1048, 1));
    CHECK(!g.assign(1048, 2).empty());
    CHECK(!g.assign(1049, 1).empty());
    CHECK(!g.service(1, Charge).empty() && !g.upgrade(1, Motor).empty());
    CHECK(s.cars[0].status == ToPickup);
    runUntil(g, [&] { return s.tick == q.pickup; });
    CHECK(s.cars[0].status == Driving);
    CHECK(order(g, 1048).pickup == q.pickup && s.cars[0].place == 0);

    success(g.closeShift());
    CHECK(!s.done && !g.closeShift().empty());
    runUntil(g, [&] { return order(g, 1048).decisionDue >= 0; });
    CHECK(g.restore(s));  // a decision must survive saving and loading
    const auto ctx = order(g, 1048).context;
    const auto episode = story(ctx);
    const auto& effect = episode.choices.at(0).effect;
    const int before = order(g, 1048).satisfaction;
    const int expectedFinish = order(g, 1048).finish + 2 * effect.minutes;
    CHECK(!g.reply(1048, -1).empty() && !g.reply(1048, 99).empty());
    success(g.reply(1048, 0));
    CHECK(!g.reply(1048, 0).empty());
    CHECK(s.report.answered == 1 && s.cash == opening + effect.cash);
    CHECK(order(g, 1048).finish >= expectedFinish);
    CHECK(order(g, 1048).satisfaction == std::clamp(before + effect.satisfaction, 0, 100));
    finish(g);
    CHECK(s.report.rides == 1 && s.report.missed == 3);
    CHECK(s.cars[0].status == Idle && s.cars[0].place == 1);
    CHECK(s.cars[0].battery <= originalBattery - q.energy);
    CHECK(s.memory[0].rides == 1 && s.memory[0].lastChoice == 0);
    CHECK(s.report.fares > 0 && s.report.expenses() > 0 && s.xp > 0);
    CHECK(s.cash == opening + s.report.income() - s.report.expenses());
    CHECK(!g.assign(1048, 1).empty());
    CHECK(!g.service(1, Charge).empty());
    success(g.nextShift());
    CHECK(s.shift == 2 && s.tick == 0 && s.history.size() == 1);
    CHECK(s.history.front().rides == 1 && s.report.rides == 0);
    CHECK(s.memory[0].rides == 1 && g.restore(s));
}

void timersAndCancellation(const City& city) {
    Game g(city, 50);
    const auto& s = g.state();
    const int opening = s.cash;
    success(g.cancel(1049));
    CHECK(!g.cancel(1049).empty() && s.cash == opening);
    CHECK(s.records.back().outcome == Rejected);
    success(g.assign(1050, 6));
    const int fee = g.cancellationCost(order(g, 1050));
    CHECK(fee > 0);
    const int previousRating = s.rating;
    success(g.cancel(1050));
    CHECK(s.cash == opening - fee && s.report.penalties == fee);
    CHECK(s.rating < previousRating && s.cars[5].status == Idle);
    CHECK(s.records.back().outcome == Cancelled);
    const int expiration = order(g, 1048).expires;
    runUntil(g, [&] { return s.tick == expiration; });
    CHECK(!g.assign(1048, 1).empty());
    CHECK(std::any_of(s.records.begin(), s.records.end(), [](const Record& r) {
        return r.order.id == 1048 && r.outcome == Expired;
    }));
    finish(g);
    CHECK(s.tick == kShiftTicks && s.report.rides == 0 && s.report.bonus == 0);

    g.newGame(72);
    success(g.assign(1048, 1));
    success(g.assign(1049, 4));
    auto simultaneous = s;
    const int sameTick = std::max(simultaneous.orders[0].pickup, simultaneous.orders[1].pickup) + 1;
    simultaneous.orders[0].incidentAt = simultaneous.orders[1].incidentAt = sameTick;
    CHECK(g.restore(simultaneous));
    runUntil(g, [&] { return s.tick == sameTick; });
    CHECK(s.report.incidents == 2 && s.report.answered == 0);
    CHECK(order(g, 1048).decisionDue > sameTick && order(g, 1049).decisionDue > sameTick);
    success(g.cancel(1048));
    CHECK(order(g, 1049).decisionDue > sameTick && !g.reply(1048, 1).empty());
    success(g.closeShift());
    finish(g); // let the other AI choose without a dispatcher
    CHECK(s.report.cancelled == 1 && s.report.rides == 1 && s.report.answered == 0);
    CHECK(s.memory[1].lastChoice >= 0);
}

void trafficAndOvertime(const City& city) {
    Game g(city, 42);
    auto parked = g.state();
    parked.cars.front().place = parked.orders.front().from;
    CHECK(g.restore(parked));
    const auto& s = g.state();
    const auto terms = g.quote(order(g, 1048), s.cars.front());
    CHECK(terms.pickup == 2); // a minute for boarding even at zero distance
    const auto first = g.cityEvent();
    runUntil(g, [&] { return s.tick == first.until; });
    CHECK(g.cityEvent().title != first.title);
    CHECK(g.quote(order(g, 1048), s.cars.front()).ride == terms.ride);

    runUntil(g, [&] { return s.tick == kShiftTicks - 1; });
    CHECK(!s.orders.empty());
    const auto& o = s.orders.front();
    const int id = o.id;
    success(g.assign(id, 1));
    CHECK(o.finish > kShiftTicks);
    g.step();
    CHECK(s.closing && !s.done && s.orders.size() == 1 && s.orders[0].id == id);
    CHECK(!g.purchase(3).empty() && g.restore(s));
    finish(g);
    CHECK(s.tick > kShiftTicks && s.report.rides == 1);
    CHECK(s.report.hours.back().rides == 1 && s.report.hours.back().income == s.report.income());
}

void servicesAndFailures(const City& city) {
    Game g(city, 19);
    const auto& s = g.state();
    int total = 0;
    for (const auto& car : s.cars) {
        total += g.serviceQuote(car, Charge).cost;
        success(g.service(car.id, Charge));
        CHECK(car.status == Charging && !g.assign(1048, car.id).empty());
    }
    CHECK(s.cash == s.report.opening - total && s.report.power == total);
    runUntil(g, [&] { return std::all_of(s.cars.begin(), s.cars.end(),
                                        [](const Car& c) { return c.status == Idle; }); });
    CHECK(std::all_of(s.cars.begin(), s.cars.end(), [](const Car& c) { return c.battery == 100; }));
    CHECK(!g.service(1, Charge).empty());
    success(g.service(1, Wash));
    success(g.service(2, Maintain));
    success(g.closeShift());
    CHECK(!s.done);
    finish(g);
    CHECK(s.cars[0].clean == 100 && s.cars[1].health == 100);
    CHECK(s.report.service > 0 && s.report.power == total);

    g.newGame(20);
    auto start = s;
    start.cars[0].battery = 1;
    CHECK(g.restore(start));
    auto q = g.quote(s.orders[0], s.cars[0]);
    CHECK(q.error.empty() && q.energy > 1 && !q.risks.empty());
    success(g.assign(1048, 1));
    runUntil(g, [&] { return s.cars[0].status == Idle; });
    CHECK(s.cars[0].battery == 0 && s.records.back().outcome == Failed);
    CHECK(s.report.penalties > 0 && s.report.cancelled == 1 && s.report.rides == 0);
    CHECK(!g.assign(1049, 1).empty());
    success(g.service(1, Charge));
    runUntil(g, [&] { return s.cars[0].status == Idle; });
    CHECK(s.cars[0].battery == 100);

    // At low charge the autonomous driver should choose a free response
    // without energy use instead of consuming the reserve for the last mile.
    g.newGame(21);
    auto reserve = s;
    reserve.cars[0].battery = g.quote(s.orders[0], s.cars[0]).energy;
    reserve.cash = reserve.report.opening = 0;
    CHECK(g.restore(reserve));
    success(g.assign(1048, 1));
    runUntil(g, [&] { return order(g, 1048).decisionDue >= 0; });
    CHECK(!g.reply(1048, 0).empty()); // paid lecture, no cash
    CHECK(order(g, 1048).decisionDue >= 0);
    success(g.closeShift());
    finish(g);
    CHECK(s.report.rides == 1 && s.report.answered == 0 && s.cars[0].battery == 0);

    // A dispatcher can still spend the reserve manually.
    CHECK(g.restore(reserve));
    success(g.assign(1048, 1));
    runUntil(g, [&] { return order(g, 1048).decisionDue >= 0; });
    success(g.reply(1048, 1));
    CHECK(order(g, 1048).previousChoice == 1 && g.restore(s));
    runUntil(g, [&] { return order(g, 1048).decisionDue >= 0; });
    CHECK(s.report.incidents == 2 && g.restore(s));
    success(g.closeShift());
    finish(g);
    CHECK(s.report.rides == 0 && s.report.cancelled == 1);
    CHECK(s.records.back().outcome == Failed && s.memory[0].lastChoice == 1);

    // Exactly sufficient battery pays the fare. Wear may still take this car
    // out of service after dropping the rider off.
    g.newGame(21);
    auto fresh = s;
    fresh.cars[0].health = kBrokenAt + 1;
    CHECK(g.restore(fresh));
    success(g.assign(1048, 1));
    auto trip = s;
    trip.orders[0].incidentAt = -1;
    trip.cars[0].battery = trip.orders[0].energy;
    CHECK(g.restore(trip));
    runUntil(g, [&] { return s.cars[0].status == Broken; });
    CHECK(s.cars[0].battery == 0 && s.report.rides == 1);
    CHECK(!g.service(1, Maintain).empty() && !g.assign(1049, 1).empty());
    success(g.service(1, Repair));
    CHECK(s.cars[0].status == Repairing && g.restore(s));
    runUntil(g, [&] { return s.cars[0].status == Idle; });
    CHECK(s.cars[0].health == 100);
}

void purchasesAndRecovery(const City& city) {
    Game g(city, 10);
    const auto& s = g.state();
    CHECK(!g.purchase(-1).empty() && !g.purchase(kModelCount).empty());
    CHECK(!g.purchase(5).empty());  // locked until rank 2
    const auto before = g.quote(s.orders[0], s.cars[0]);
    const int level = g.comfort(s.cars[0]);
    success(g.upgrade(1, Battery));
    success(g.upgrade(1, Cabin));
    success(g.upgrade(1, Motor));
    const auto after = g.quote(s.orders[0], s.cars[0]);
    CHECK(after.energy < before.energy && after.ride < before.ride && g.comfort(s.cars[0]) > level);
    CHECK(!g.upgrade(1, Battery).empty());
    const auto price = g.purchaseQuote(4).cost;
    const int cash = s.cash;
    success(g.purchase(4));
    CHECK(s.cash == cash - price && s.cars.size() == 7 && s.cars.back().id == 7);
    CHECK(!g.purchase(4).empty() && g.restore(s));

    g.newGame(11);
    auto broke = s;
    broke.cash = broke.report.opening = 0;
    CHECK(g.restore(broke));
    CHECK(!g.purchase(3).empty() && !g.upgrade(1, Motor).empty() && !g.service(1, Wash).empty());
    CHECK(s.cash == 0 && s.report.expenses() == 0);
    for (auto& car : broke.cars) {
        car.status = Broken;
        car.health = car.battery = 0;
    }
    CHECK(g.restore(broke));
    CHECK(!g.service(1, Repair).empty());
    success(g.closeShift());
    success(g.nextShift());
    CHECK(s.cars.front().status == Idle && s.cars.front().battery == 100);
    success(g.assign(s.orders.front().id, 1));
    success(g.closeShift());
    finish(g);
    CHECK(s.report.rides == 1 && s.cash > 0);

    g.newGame(12);
    auto large = s;
    large.cash = large.report.opening = 2'000'000;
    CHECK(g.restore(large));
    while (s.cars.size() < kMaxCars) success(g.purchase(0));
    CHECK(!g.purchase(0).empty() && s.cars.size() == kMaxCars && g.restore(s));
}

void rejectCorruption(const City& city) {
    Game g(city);
    success(g.assign(1048, 1));
    const auto original = g.state();
    auto invalid = [&](auto damage) {
        auto copy = original;
        damage(copy);
        CHECK(!g.restore(std::move(copy)));
        CHECK(g.state().tick == original.tick && g.state().cars[0].order == 1048);
        CHECK(g.state().rng == original.rng && g.state().cash == original.cash);
    };
    invalid([](auto& s) { s.rng = 0; });
    invalid([](auto& s) { s.tick = -1; });
    invalid([](auto& s) { s.cars[0].battery = 101; });
    invalid([](auto& s) { s.cars[0].id = 2; });
    invalid([](auto& s) { s.cars[0].order = 0; });
    invalid([](auto& s) { s.orders[0].car = 99; });
    invalid([](auto& s) { s.orders[0].finish = 0; });
    invalid([](auto& s) { s.orders[1].id = 1048; });
    invalid([](auto& s) { s.orders[1].from = std::numeric_limits<int>::max(); });
    invalid([](auto& s) { s.orders[0].context.person = kPersonCount; });
    invalid([](auto& s) { s.orders[0].decisionDue = 0; });
    invalid([](auto& s) { s.orders[0].previousChoice = 10; });
    invalid([](auto& s) { s.report.fares = std::numeric_limits<int>::max(); });
    invalid([](auto& s) { s.log.back().order = 1234567; });
    invalid([](auto& s) { s.done = true; });
}

void playShift(Game& g) {
    const auto& s = g.state();
    Game reload(g.city());
    while (!s.done && s.tick < 2 * kShiftTicks) {
        std::vector<int> questions;
        for (const auto& o : s.orders) if (o.decisionDue >= 0) questions.push_back(o.id);
        for (int id : questions) {
            const auto& o = order(g, id);
            const auto prompt = story(o.context, o.previousChoice);
            success(g.reply(id, prompt.autonomous));
        }
        if (!s.closing) {
            for (const auto& o : s.orders) {
                if (o.car) continue;
                int best = 0, top = 0;
                for (const auto& car : s.cars) {
                    const auto q = g.quote(o, car);
                    if (!q.error.empty() || q.energy + 5 > car.battery) continue;
                    const int value = q.satisfaction * 5 - q.pickup;
                    if (value > top) { top = value; best = car.id; }
                }
                if (best) success(g.assign(o.id, best));
            }
            for (const auto& c : s.cars) {
                if (c.status == Broken) success(g.service(c.id, Repair));
                else if (c.status != Idle) continue;
                else if (c.battery < 30) success(g.service(c.id, Charge));
                else if (c.health < 55) success(g.service(c.id, Maintain));
                else if (c.clean < 62) success(g.service(c.id, Wash));
            }
        }
        g.step();
        if (s.tick % 10 == 0) {
            CHECK(reload.restore(s));
            // An unassisted tick must be identical after resuming.
            auto replay = g;
            replay.step();
            reload.step();
            CHECK(replay.state().rng == reload.state().rng);
            CHECK(replay.state().cash == reload.state().cash);
            CHECK(replay.state().nextEntry == reload.state().nextEntry);
        }
    }
    CHECK(s.done && s.report.rides >= 10);
    CHECK(s.cash == s.report.opening + s.report.income() - s.report.expenses());
    CHECK(s.report.bonus == (s.report.progress >= s.report.target ? s.report.reward : 0));
    CHECK(g.restore(s));
}

void campaign(const City& city) {
    Game g(city, 17);
    const auto& s = g.state();
    for (int shift = 1; shift <= 8; ++shift) {
        CHECK(s.shift == shift && !s.done);
        playShift(g);
        if (shift == 1) CHECK(g.level() >= 2 && s.report.bonus > 0);
        success(g.nextShift());
    }
    CHECK(g.level() == kMaxLevel && g.purchaseQuote(8).error.empty());
    CHECK(std::all_of(s.memory.begin(), s.memory.end(), [](const Memory& m) { return m.rides > 0; }));
    CHECK(s.report.opening == s.cash && s.history.size() == 8);
    while (s.shift < kMaxHistory + 5) {
        success(g.closeShift());
        success(g.nextShift());
    }
    CHECK(s.history.size() == kMaxHistory && s.history.front().shift == s.shift - kMaxHistory);
    CHECK(g.restore(s));
}

} // namespace

int main(int argc, char** argv) try {
    CHECK(argc == 2);
    const orbit::City city(argv[1]);
    dispatch(city);
    timersAndCancellation(city);
    trafficAndOvertime(city);
    servicesAndFailures(city);
    purchasesAndRecovery(city);
    rejectCorruption(city);
    campaign(city);
    std::cout << "Dispatch, tariffs, timers, incidents, services, recovery, validation and campaign passed.\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
