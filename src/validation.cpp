#include "game.hpp"

#include <algorithm>
#include <array>
#include <exception>
#include <unordered_set>
#include <utility>

namespace orbit {
namespace {
// Validate before doing arithmetic with any decoded values. Leave enough
// headroom for the largest permitted shift, including a loaded closing route.
constexpr int lastTick = kShiftTicks + 512;
constexpr int maxCounter = 1'000'000'000;
constexpr int maxAmount = 20'000'000;
constexpr int maxRecords = 512;

bool within(int n, int lo, int hi) {
    return n >= lo && n <= hi;
}

bool validMemory(const Memory& m) {
    if (m.rides == 0) return m.lastScore == 0 && m.lastChoice == -1;
    return within(m.rides, 1, maxCounter) && within(m.lastChoice, -1, 2) && within(m.lastScore, 100, 500);
}

bool validReport(const Report& r, int shift, bool final) {
    if (r.shift != shift || !within(r.opening, 0, maxCounter) ||
        !within(r.startRating, 100, 500) || !within(r.endRating, 100, 500) ||
        !within(r.startXP, 0, maxCounter) || !within(r.endXP, r.startXP, maxCounter) ||
        !within(r.rides, 0, maxRecords) || !within(r.missed, 0, maxRecords) ||
        !within(r.cancelled, 0, maxRecords) || !within(r.satisfied, 0, r.rides) ||
        !within(r.scoreSum, 100 * r.rides, 500 * r.rides) ||
        !within(r.incidents, 0, 2 * maxRecords) || !within(r.answered, 0, r.incidents) ||
        !within(r.reward, 1, maxAmount) || !within(r.target, 1, maxAmount) ||
        r.goal.empty() || r.goal.size() > 512) return false;
    for (int n : {r.fares, r.tips, r.extra, r.bonus, r.power, r.service, r.purchases, r.penalties, r.other})
        if (!within(n, 0, maxAmount)) return false;
    const std::array<int, 3> goals{r.fares + r.tips + r.extra, r.satisfied, r.rides};
    if (r.progress != goals[(shift - 1) % 3] ||
        r.bonus != (final && r.progress >= r.target ? r.reward : 0)) return false;
    Hour total;
    for (const auto& h : r.hours) {
        if (!within(h.income, 0, maxAmount) || !within(h.expenses, 0, maxAmount) ||
            !within(h.rides, 0, maxRecords)) return false;
        total.income += h.income;
        total.expenses += h.expenses;
        total.rides += h.rides;
    }
    return total.income == r.income() && total.expenses == r.expenses() && total.rides == r.rides &&
           within(r.opening + r.income() - r.expenses(), 0, maxCounter);
}

bool validCar(const Car& c, int id, int tick, int places) {
    if (c.id != id || !within(c.model, 0, kModelCount - 1) || !within(c.place, 0, places - 1) ||
        !within(c.battery, 0, 100) || !within(c.health, 0, 100) || !within(c.clean, 0, 100) ||
        !within(c.status, Idle, Broken) || !within(c.since, 0, tick) ||
        !within(c.rides, 0, maxCounter) || !within(c.earned, 0, maxCounter)) return false;
    for (int grade : c.upgrades) if (!within(grade, 0, kMaxUpgrade)) return false;
    if ((c.status == Broken || c.status == Repairing) != (c.health <= kBrokenAt)) return false;
    if (c.status == Idle || c.status == Broken) return c.until == 0 && c.order == 0;
    if (!within(c.until, tick + 1, lastTick)) return false;
    if (c.status == Driving || c.status == ToPickup) return c.order > 0;
    return c.order == 0;
}

bool validOrder(const Order& o, const GameState& s, int at, int places, bool current) {
    const auto& ctx = o.context;
    if (!within(o.id, 1048, s.nextOrder - 1) || !within(ctx.person, 0, kPersonCount - 1) ||
        !within(ctx.model, 0, kModelCount - 1) || ctx.shift != s.shift || !within(ctx.variant, 0, 9999) ||
        !validMemory(ctx.memory) || o.tier != people()[ctx.person].tier ||
        !within(o.from, 0, places - 1) || !within(o.to, 0, places - 1) || o.from == o.to ||
        !within(o.price, 1, 10000) || !within(o.created, 0, at) ||
        !within(o.expires, o.created + 1, kShiftTicks) || !within(o.promised, 2, 60) ||
        !within(o.duration, 2, 256) || o.unusual.size() > 1024 ||
        !within(o.car, 0, static_cast<int>(s.cars.size()))) return false;
    if (!o.car) {
        return (!current || (!s.closing && o.expires > at)) &&
               !o.assigned && !o.pickup && !o.finish && !o.energy && !o.satisfaction &&
               o.incidentAt == -1 && o.decisionDue == -1 && o.previousChoice == -1 && o.lastChoice == -1;
    }

    const auto& car = s.cars[o.car - 1];
    if (car.model != ctx.model || !within(o.assigned, o.created, std::min(at, o.expires - 1)) ||
        !within(o.pickup, o.assigned + 1, lastTick) || !within(o.finish, o.pickup + o.duration, lastTick) ||
        !within(o.energy, 1, 200) || !within(o.satisfaction, 0, 100) ||
        !within(o.previousChoice, -1, 2) || !within(o.lastChoice, -1, 2)) return false;
    if (current) {
        if (car.order != o.id || o.finish <= at) return false;
        if (at < o.pickup) {
            if (car.status != ToPickup || car.since != o.assigned || car.until != o.pickup) return false;
        } else if (car.status != Driving || car.since != o.pickup || car.until != o.finish ||
                   car.place != o.from) return false;
    }
    const bool planned = o.incidentAt != -1;
    const bool pending = o.decisionDue != -1;
    if ((planned || pending) && (!current || (planned && pending) || o.lastChoice != o.previousChoice)) return false;
    if (planned && !within(o.incidentAt, std::max(o.pickup, at) + 1, o.finish - 1)) return false;
    if (pending && (at < o.pickup || !within(o.decisionDue, at + 1, o.finish))) return false;
    if (o.lastChoice != -1 && at < o.pickup) return false;
    if (o.previousChoice >= 0) {
        if (o.lastChoice == -1) return false;
        const auto initial = story(ctx);
        if (o.previousChoice >= static_cast<int>(initial.choices.size()) ||
            !initial.choices[o.previousChoice].followUp) return false;
    }
    if (o.lastChoice >= 0 && o.lastChoice != o.previousChoice &&
        o.lastChoice >= static_cast<int>(story(ctx, o.previousChoice).choices.size())) return false;
    return true;
}

bool validState(const GameState& s, int places) {
    if (!s.rng || !within(s.shift, 1, maxCounter) || !within(s.tick, 0, lastTick) ||
        !within(s.nextSpawn, 0, lastTick) || !within(s.nextOrder, 1048, maxCounter) ||
        !within(s.nextEntry, 1, maxCounter) || !within(s.cash, 0, maxCounter) ||
        !within(s.rating, 100, 500) || !within(s.xp, 0, maxCounter) ||
        s.cars.empty() || s.cars.size() > kMaxCars || s.orders.size() > kMaxCars + 12 ||
        s.records.size() + s.orders.size() > maxRecords || s.log.size() > kMaxLog ||
        s.history.size() != std::min<std::size_t>(s.shift - 1, kMaxHistory) ||
        (!s.closing && (s.done || s.tick >= kShiftTicks))) return false;
    for (const auto& m : s.memory) if (!validMemory(m)) return false;

    const auto& r = s.report;
    if (!validReport(r, s.shift, s.done) || s.cash != r.opening + r.income() - r.expenses() ||
        s.rating != r.endRating || s.xp != r.endXP) return false;
    int previousShift = s.shift;
    auto* next = &r;
    for (auto it = s.history.rbegin(); it != s.history.rend(); ++it) {
        if (!validReport(*it, --previousShift, true) ||
            it->opening + it->income() - it->expenses() != next->opening ||
            it->endRating != next->startRating || it->endXP != next->startXP) return false;
        next = &*it;
    }

    bool busy = false;
    int assigned = 0;
    for (std::size_t i = 0; i < s.cars.size(); ++i) {
        const auto& car = s.cars[i];
        if (!validCar(car, static_cast<int>(i) + 1, s.tick, places)) return false;
        if (car.status != Idle && car.status != Broken) busy = true;
        if (car.order) ++assigned;
    }
    if (s.closing && s.done == busy) return false;

    std::unordered_set<int> ids;
    int previousId = 0;
    int pending = 0;
    for (const auto& order : s.orders) {
        if (!validOrder(order, s, s.tick, places, true) || order.id <= previousId) return false;
        ids.insert(order.id);
        previousId = order.id;
        if (order.car) --assigned;
        if (order.decisionDue >= 0) ++pending;
    }
    if (assigned != 0) return false; // every occupied car links back to a live ride
    if (r.answered + pending > r.incidents) return false;

    int previousTick = 0;
    Report recorded;
    for (const auto& rec : s.records) {
        if (!within(rec.tick, previousTick, s.tick) || !ids.insert(rec.order.id).second ||
            !validOrder(rec.order, s, rec.tick, places, false) || rec.review.size() > 4096 ||
            !within(rec.outcome, Delivered, Failed) || !within(rec.paid, 0, rec.order.price) ||
            !within(rec.tip, 0, rec.paid)) return false;
        previousTick = rec.tick;
        if (rec.outcome == Delivered) {
            if (!rec.order.car || rec.tick != rec.order.finish || rec.score != 100 + 4 * rec.order.satisfaction)
                return false;
            recorded.fares += rec.paid;
            recorded.tips += rec.tip;
            recorded.scoreSum += rec.score;
            ++recorded.rides;
            if (rec.score >= 450) ++recorded.satisfied;
        } else if (rec.outcome == Cancelled || rec.outcome == Failed) {
            if (!rec.order.car || rec.paid || rec.tip || rec.score != (rec.outcome == Failed ? 100 : 200))
                return false;
            ++recorded.cancelled;
        } else {
            if (rec.order.car || rec.score || rec.paid || rec.tip) return false;
            ++recorded.missed;
        }
    }
    if (r.fares != recorded.fares || r.tips != recorded.tips || r.scoreSum != recorded.scoreSum ||
        r.rides != recorded.rides || r.missed != recorded.missed ||
        r.cancelled != recorded.cancelled || r.satisfied != recorded.satisfied) return false;

    previousTick = 0;
    previousId = 0;
    for (const auto& entry : s.log) {
        if (!within(entry.id, previousId + 1, s.nextEntry - 1) || !within(entry.tick, previousTick, s.tick) ||
            !within(entry.type, Info, Milestone) || !within(entry.car, 0, static_cast<int>(s.cars.size())) ||
            (entry.order && !ids.contains(entry.order)) || entry.title.size() > 1024 || entry.text.size() > 4096)
            return false;
        previousTick = entry.tick;
        previousId = entry.id;
    }
    return true;
}
} // namespace

bool Game::restore(GameState state) {
    try {
        if (!validState(state, static_cast<int>(city_.places().size()))) return false;
    } catch (const std::exception&) {
        return false;
    }
    s_ = std::move(state);
    return true;
}

} // namespace orbit
