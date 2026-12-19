#pragma once

#include "characters.hpp"
#include "city.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

namespace orbit {
inline constexpr int kShiftTicks = 480;   // 2 ticks per in-game minute
inline constexpr int kMaxCars = 100;
inline constexpr int kMaxLevel = 5;
inline constexpr int kMaxUpgrade = 3;
inline constexpr int kMaxLog = 160;
inline constexpr int kMaxHistory = 30;
inline constexpr int kBrokenAt = 20;

enum CarStatus { Idle, ToPickup, Driving, Charging, Washing, Maintenance, Repairing, Broken };
enum Service { Charge, Wash, Maintain, Repair, ServiceCount };
enum Upgrade { Battery, Cabin, Motor, UpgradeCount };
enum Outcome { Delivered, Rejected, Expired, Cancelled, Failed };
enum EventType { Info, NewOrder, Radio, Conflict, Resolved, Payment, Warning, ServiceDone, Milestone };

struct Car {
    int id = 0, model = 0, place = 0;
    int battery = 100, health = 100, clean = 100; // 0..100, high is good
    CarStatus status = Idle;
    int order = 0, since = 0, until = 0;
    int rides = 0, earned = 0;
    std::array<int, UpgradeCount> upgrades{};
};

struct Order {
    int id = 0;
    Context context;
    Tier tier = Economy;
    int from = 0, to = 0;
    int price = 0, created = 0, expires = 0, promised = 0; // ticks, promised = target pickup duration
    int duration = 0;                // estimated ride duration in ticks
    std::string unusual;             // special circumstances if present
    int car = 0;                     // zero = waiting for dispatch
    int assigned = 0, pickup = 0, finish = 0; // absolute ticks
    int energy = 0, satisfaction = 0;
    int incidentAt = -1;             // -1 when no incident is scheduled
    int decisionDue = -1;            // >=0 when a reply is needed
    int previousChoice = -1;         // -1 unless there is a follow-up
    int lastChoice = -1;
};

struct Record {
    Order order;
    int tick = 0;
    Outcome outcome = Delivered;
    int score = 0, paid = 0, tip = 0;
    std::string review;
};

struct Entry {
    int id = 0, tick = 0;
    EventType type = Info;
    int car = 0, order = 0;
    std::string title, text;
};

struct Hour {
    int income = 0, expenses = 0, rides = 0;
};

struct Report {
    int shift = 1;
    int opening = 0, fares = 0, tips = 0, extra = 0, bonus = 0;
    int power = 0, service = 0, purchases = 0, penalties = 0, other = 0;
    int rides = 0, missed = 0, cancelled = 0, satisfied = 0, scoreSum = 0;
    int incidents = 0, answered = 0;
    int startRating = 0, endRating = 0, startXP = 0, endXP = 0;
    std::array<Hour, 4> hours{};
    std::string goal;
    int target = 0, progress = 0, reward = 0;
    int income() const { return fares + tips + extra + bonus; }
    int expenses() const { return power + service + purchases + penalties + other; }
};

struct GameState {
    std::uint32_t rng = 1;
    int shift = 1, tick = 0, cash = 0, xp = 0, rating = 492;
    bool closing = false, done = false;
    int nextSpawn = 0, nextOrder = 1048, nextEntry = 1;
    std::array<Memory, kPersonCount> memory{};
    std::vector<Car> cars;
    std::vector<Order> orders;        // waiting and in progress, oldest first
    std::vector<Record> records;      // current shift, oldest first
    std::vector<Entry> log;           // bounded, oldest first
    Report report;                    // current shift, incl. final results when done
    std::vector<Report> history;      // prior shifts only, oldest first
};

// Empty 'error' means that the action is possible. Risks do not prevent dispatch.
struct Quote {
    std::string error;
    int pickup = 0, ride = 0;         // durations, ticks
    int energy = 0, satisfaction = 0; // estimated consumption and 0..100
    std::vector<std::string> risks;
};
struct Offer {
    std::string error;
    int cost = 0, ticks = 0;
};
struct CityEvent {
    std::string title, description;
    int until = 0;
};

class Game {
public:
    explicit Game(const City& city, std::uint32_t seed = 1);
    const GameState& state() const { return s_; }
    const City& city() const { return city_; }
    // Must reject corrupt, inconsistent or out-of-range data before replacing s_.
    bool restore(GameState state);
    void newGame(std::uint32_t seed);
    void step();                      // one simulation tick, no wall clock

    int level() const;
    static int xpFor(int level);
    static std::string rank(int level);
    int comfort(const Car& car) const;
    CityEvent cityEvent() const;
    Quote quote(const Order& order, const Car& car) const;
    int cancellationCost(const Order& order) const;
    int maxPayout(const Order& order, const Car& car) const;  // fare excluding tips
    Offer serviceQuote(const Car& car, Service kind) const;
    Offer upgradeQuote(const Car& car, Upgrade kind) const;
    Offer purchaseQuote(int model) const;

    // Commands return an empty string on success or a Russian error message.
    std::string assign(int order, int car);
    std::string cancel(int order);    // decline waiting / cancel current
    std::string reply(int order, int choice);
    std::string service(int car, Service kind);
    std::string upgrade(int car, Upgrade kind);
    std::string purchase(int model);
    std::string closeShift();        // stop accepting, finish pending trips
    std::string nextShift();

private:
    const City& city_;
    GameState s_;

    // The tariff and traffic window lock in at the time of the request.
    struct Conditions {
        const char* title;
        const char* description;
        int until;
        std::array<int, 3> fares{100, 100, 100}; // percentages
        int time = 100, power = 100, demand = 100;
    };
    Conditions conditions(int tick) const;
    int roll(int limit);
    int orderIndex(int id) const;
    Car* findCar(int id);
    void log(EventType type, std::string title, std::string text, int car = 0, int order = 0);
    void startShift();
    void settleIfReady();
    void gainExperience(int amount);
    void rate(int score);

    void spawn();
    void createOrder(int person, int from, int to, int variant, int ttl);
    void advanceOrder(std::size_t index);
    std::string decide(std::size_t index, int choice, bool automatic);
    void finishOrder(std::size_t index, Outcome outcome, std::string reason = {});
    void settleFare(Car& car, Record& record);
    void finishService(Car& car);
    void credit(int amount, int Report::*category);
    void debit(int amount, int Report::*category);
    void updateGoal();
    Hour& hour();
};

} // namespace orbit
