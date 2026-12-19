#include "presentation.hpp"

namespace orbit {
using json = nlohmann::json;

NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Person, name, archetype, rating, tier, wishes, patience, level)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Model, name, tier, personality, bio, specialty, comfort, speed,
                                  consumption, level, cost)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Offer, error, cost, ticks)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Quote, error, pickup, ride, energy, satisfaction, risks)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(CityEvent, title, description, until)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(LastEncounter, title, decision, outcome)
NLOHMANN_DEFINE_TYPE_NON_INTRUSIVE(Effect, satisfaction, cash, minutes, energy, wear, dirt)

json catalog(const Game& game) {
    json levels = json::array();
    for (int i = 1; i <= kMaxLevel; ++i)
        levels.push_back({{"name", Game::rank(i)}, {"xp", Game::xpFor(i)}});

    json places = json::array(), paths = json::array();
    const auto& city = game.city();
    const int count = static_cast<int>(city.places().size());
    for (int i = 0; i < count; ++i) {
        const auto& p = city.places()[i];
        places.push_back({{"name", p.name}, {"district", p.district}, {"level", p.level},
                          {"point", {p.point.x, p.point.y}}});
        json row = json::array();
        for (int j = 0; j < count; ++j) {
            const auto& route = city.route(i, j);
            json coords = json::array();
            for (const auto& pt : route.points) coords.push_back({pt.x, pt.y});
            row.push_back({{"meters", route.meters}, {"minutes", route.minutes}, {"points", std::move(coords)}});
        }
        paths.push_back(std::move(row));
    }
    return {{"people", people()}, {"models", models()}, {"places", std::move(places)},
            {"routes", std::move(paths)}, {"levels", std::move(levels)},
            {"shiftTicks", kShiftTicks}, {"maxCars", kMaxCars}};
}

json detail(const Game& game) {
    const auto& state = game.state();
    json vehicles = json::object(), orders = json::object(), store = json::array();
    for (int id = 0; id < kModelCount; ++id) store.push_back(game.purchaseQuote(id));
    for (const auto& car : state.cars) {
        json service = json::array(), upgrades = json::array();
        for (int k = 0; k < ServiceCount; ++k)
            service.push_back(game.serviceQuote(car, static_cast<Service>(k)));
        for (int k = 0; k < UpgradeCount; ++k)
            upgrades.push_back(game.upgradeQuote(car, static_cast<Upgrade>(k)));
        vehicles[std::to_string(car.id)] = {{"comfort", game.comfort(car)}, {"service", std::move(service)},
                                         {"upgrades", std::move(upgrades)}};
    }

    for (const auto& order : state.orders) {
        json data = {{"line", requestLine(order.context)}, {"penalty", game.cancellationCost(order)}};
        if (!order.car) {
            json quotes = json::object();
            for (const auto& car : state.cars) {
                if (car.status != Idle) continue;
                json quote = game.quote(order, car);
                quote["maxPayout"] = game.maxPayout(order, car);
                quotes[std::to_string(car.id)] = std::move(quote);
            }
            data["quotes"] = std::move(quotes);
        }
        if (order.decisionDue >= 0) {
            const auto incident = story(order.context, order.previousChoice);
            json choices = json::array();
            // The player sees the trade-offs, but the reply is revealed only on resolution.
            for (const auto& choice : incident.choices)
                choices.push_back({{"label", choice.label}, {"effect", choice.effect}});
            data["story"] = {{"title", incident.title}, {"passenger", incident.passenger},
                             {"car", incident.car}, {"choices", std::move(choices)}};
        }
        orders[std::to_string(order.id)] = std::move(data);
    }
    json encounters = json::object();
    for (int id = 0; id < kPersonCount; ++id) {
        const auto& memory = state.memory[id];
        if (memory.rides && memory.lastChoice >= 0)
            encounters[std::to_string(id)] = lastEncounter(id, memory);
    }
    return {{"level", game.level()}, {"event", game.cityEvent()}, {"cars", std::move(vehicles)},
            {"encounters", std::move(encounters)},
            {"orders", std::move(orders)}, {"store", std::move(store)}};
}

} // namespace orbit
