#pragma once

// The wire image and the save file share one schema. The simulation has no
// dependency on JSON and never has to interpret an untrusted variant value.

#include "game.hpp"
#include <json.hpp>

#include <limits>
#include <stdexcept>
#include <string_view>

namespace orbit {
namespace codec {
using Json = nlohmann::json;

// FNV-1a is a lightweight check against accidental damage, not authentication.
// The JSON map serializes with sorted keys, independent of input indentation.
inline std::uint32_t checksum(const Json& payload) {
    std::uint32_t value = 2166136261u;
    for (unsigned char byte : payload.dump()) value = (value ^ byte) * 16777619u;
    return value;
}

inline Json parse(std::string_view bytes) {
    // Limit nesting before the DOM is built, including in otherwise ignored
    // fields. Throw rather than silently discarding an invalid subtree.
    return Json::parse(bytes, [](int depth, Json::parse_event_t, const Json&) {
        if (depth > 24) throw std::invalid_argument("Excessive nesting");
        return true;
    });
}

inline int integer(const Json& value, int lo = std::numeric_limits<int>::min(),
                   int hi = std::numeric_limits<int>::max()) {
    // json.get<int>() alone permits floating-point truncation, booleans and
    // narrowing of out-of-range unsigned values.
    if (!value.is_number_integer() ||
        (value.is_number_unsigned() && value.get<std::uint64_t>() >
                                          std::uint64_t(std::numeric_limits<int>::max())))
        throw std::invalid_argument("Expected an integer");
    const auto n = value.get<std::int64_t>();
    if (n < lo || n > hi) throw std::out_of_range("Integer outside allowed range");
    return static_cast<int>(n);
}

inline void checkNumbers(const Json& value) {
    // No array in a valid snapshot exceeds 512 items. Bound allocations
    // before deserializing vectors of full C++ records from untrusted input.
    if (value.is_array() && value.size() > 512)
        throw std::invalid_argument("Excessive saved array");
    if (value.is_structured()) {
        for (const auto& child : value) checkNumbers(child);
    } else if (value.is_number()) {
        integer(value);
    }
}
} // namespace codec

// Validate the full numeric range *before* converting to an unscoped enum.
inline void from_json(const codec::Json& j, Tier& t) {
    t = static_cast<Tier>(codec::integer(j, Economy, Business));
}
inline void from_json(const codec::Json& j, CarStatus& t) {
    t = static_cast<CarStatus>(codec::integer(j, Idle, Broken));
}
inline void from_json(const codec::Json& j, Outcome& t) {
    t = static_cast<Outcome>(codec::integer(j, Delivered, Failed));
}
inline void from_json(const codec::Json& j, EventType& t) {
    t = static_cast<EventType>(codec::integer(j, Info, Milestone));
}

NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Memory, rides, lastChoice, lastScore)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Context, person, model, shift, variant, memory)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Car, id, model, place, battery, health, clean, status,
                                   order, since, until, rides, earned, upgrades)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Order, id, context, tier, from, to, price, created,
                                   expires, promised, duration, unusual, car, assigned,
                                   pickup, finish, energy, satisfaction, incidentAt,
                                   decisionDue, previousChoice, lastChoice)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Record, order, tick, outcome, score, paid, tip, review)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Entry, id, tick, type, car, order, title, text)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Hour, income, expenses, rides)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Report, shift, opening, fares, tips, extra, bonus, power,
                                   service, purchases, penalties, other, rides, missed,
                                   cancelled, satisfied, scoreSum, incidents, answered,
                                   startRating, endRating, startXP, endXP, hours, goal,
                                   target, progress, reward)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(GameState, rng, shift, tick, cash, xp, rating, closing,
                                   done, nextSpawn, nextOrder, nextEntry, memory, cars,
                                   orders, records, log, report, history)

namespace codec {
inline GameState decode(const Json& data) {
    const auto& seed = data.at("rng");
    if (!seed.is_number_unsigned() ||
        seed.get<std::uint64_t>() > std::numeric_limits<std::uint32_t>::max())
        throw std::invalid_argument("Invalid random state");

    for (const auto& [key, value] : data.items())
        if (key != "rng") checkNumbers(value);
    auto state = data.get<GameState>();
    // Reject extra array elements, unknown schema fields and implicit type
    // conversions. Domain constraints and cross-references belong to Game.
    if (Json(state) != data) throw std::invalid_argument("Unexpected game field");
    return state;
}
} // namespace codec
} // namespace orbit
