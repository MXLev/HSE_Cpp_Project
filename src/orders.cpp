#include "game.hpp"

#include <algorithm>
#include <array>
#include <utility>

namespace orbit {
namespace {
constexpr std::array<int, 3> flagFall{130, 185, 275};
constexpr std::array<int, 3> perKm{46, 72, 112};
constexpr std::array<int, 3> perMinute{5, 8, 12};
constexpr std::array<int, 3> cleanFloor{45, 70, 88};
constexpr std::array<int, 3> healthFloor{35, 58, 80};
constexpr std::array<int, 3> comfortFloor{55, 75, 92};

template <std::size_t N>
bool has(const std::array<Wish, N>& list, Wish item) {
    return std::find(list.begin(), list.end(), item) != list.end();
}

// Integer rounding avoids floating-point differences between saved replays.
int travelTicks(int baseMinutes, int trafficPercent, int speedPercent) {
    return 2 * std::max(1, (baseMinutes * trafficPercent + speedPercent / 2) / speedPercent);
}

int wearAfterRide(int energy, const Car& car) {
    return std::max(1, ((1 + energy / 5) * (100 - 12 * car.upgrades[Motor]) + 50) / 100);
}

// Stops added by a dialogue have their own one-off energy cost. Count only
// the original driving ticks when reserving power for the rest of the route.
int energySpent(const Order& order, int tick) {
    const int drivingTicks = order.pickup - order.assigned + order.duration;
    return order.energy * std::clamp(tick - order.assigned, 0, drivingTicks) / drivingTicks;
}
} // namespace

void Game::createOrder(int person, int from, int to, int variant, int ttl) {
    const auto& passenger = people()[person];
    const auto& route = city_.route(from, to);
    const auto traffic = conditions(s_.tick);
    const auto tier = passenger.tier;
    auto& order = s_.orders.emplace_back();
    order.id = s_.nextOrder++;
    order.context = {person, 0, s_.shift, variant, s_.memory[person]};
    order.tier = tier;
    order.from = from;
    order.to = to;
    order.created = s_.tick;
    order.expires = std::min(kShiftTicks, s_.tick + ttl);
    order.promised = 2 * passenger.patience;
    order.duration = travelTicks(route.minutes, traffic.time, 100);

    int multiplier = traffic.fares[tier];
    if (has(passenger.wishes, Pet)) {
        order.unusual = "Питомец · без защиты салон испачкается сильнее";
    } else if (variant % 11 == 3) {
        multiplier += 15;
        order.promised = std::max(6, order.promised - 6);
        order.unusual = "Срочная подача · доплата 15%";
    } else if (multiplier > 100) {
        order.unusual = "Высокий спрос · доплата " + std::to_string(multiplier - 100) + "%";
    }
    const int base = flagFall[tier] + route.meters * perKm[tier] / 1000 + route.minutes * perMinute[tier];
    order.price = ((base * multiplier + 500) / 1000) * 10;
    if (s_.tick != 0) {
        log(NewOrder, "Заказ №" + std::to_string(order.id), passenger.name + " · " +
            city_.places()[from].name + " → " + city_.places()[to].name, 0, order.id);
    }
}

void Game::spawn() {
    const auto traffic = conditions(s_.tick);
    const int levelIndex = level() - 1;
    const int expansion = std::clamp(static_cast<int>(s_.cars.size()) - 6, 0, 6);
    int waiting = 0;
    std::array<bool, kPersonCount> active{};
    for (const auto& order : s_.orders) {
        active[order.context.person] = true;
        if (!order.car) ++waiting;
    }
    s_.nextSpawn = s_.tick + 4;
    if (waiting >= 4 + levelIndex / 2 + expansion / 2 || s_.tick + 8 >= kShiftTicks) return;

    // Draw without replacement among active passengers. Prefer new faces,
    // the most requested tariff and people who did not just get out of a car.
    std::array<int, kPersonCount> weights{};
    constexpr std::array<int, 3> popularity{8, 6, 3};
    int total = 0;
    for (int i = 0; i < kPersonCount; ++i) {
        const auto& person = people()[i];
        if (active[i] || person.level > level()) continue;
        int weight = popularity[person.tier] * traffic.fares[person.tier];
        if (!s_.memory[i].rides) weight *= 2;
        for (auto it = s_.records.rbegin(); it != s_.records.rend() && it - s_.records.rbegin() < 3; ++it)
            if (it->order.context.person == i) weight /= 6;
        weights[i] = std::max(1, weight);
        total += weights[i];
    }
    if (total == 0) return;
    int person = 0;
    int ticket = roll(total);
    while (ticket >= weights[person]) {
        ticket -= weights[person];
        ++person;
    }

    std::vector<int> places;
    for (int i = 0; i < static_cast<int>(city_.places().size()); ++i) {
        if (city_.places()[i].level <= level()) places.push_back(i);
    }
    const int count = static_cast<int>(places.size());
    const int from = places[roll(count)];
    int to = from;
    // A circular search always terminates, even on a sparse district map.
    const int start = roll(count);
    for (int n = 0; n < count; ++n) {
        const int candidate = places[(start + n) % count];
        if (candidate == from) continue;
        to = candidate;
        const int distance = city_.route(from, to).meters;
        if (distance >= 1800 && distance <= 8500 + levelIndex * 700) break;
    }
    const int variant = 1 + roll(9999);
    const int ttl = 65 + roll(27) - 5 * levelIndex;
    createOrder(person, from, to, variant, ttl);
    const int interval = 22 + roll(7) - 2 * levelIndex - expansion;
    s_.nextSpawn = s_.tick + std::max(9, interval * 100 / traffic.demand);
}

Quote Game::quote(const Order& order, const Car& car) const {
    Quote q;
    if (s_.closing) q.error = "Приём заявок завершён.";
    else if (order.car) q.error = "Машина уже назначена.";
    else if (car.status == Broken) q.error = "Нужен ремонт.";
    else if (car.status != Idle) q.error = "Машина занята.";
    else if (car.battery == 0) q.error = "Нужна зарядка.";
    if (!q.error.empty()) return q;

    const auto& approach = city_.route(car.place, order.from);
    const auto& ride = city_.route(order.from, order.to);
    const auto& model = models()[car.model];
    const auto& person = people()[order.context.person];
    const auto traffic = conditions(order.created);
    const int speed = model.speed + 6 * car.upgrades[Motor] - (car.health < 50 ? 8 : 0);
    q.pickup = travelTicks(approach.minutes, traffic.time, speed);
    q.ride = travelTicks(ride.minutes, traffic.time, speed);
    // 2% for starting a car and conditioning the cabin, plus 1.4% per km.
    constexpr auto scale = 10'000LL * 100 * 100 * 100;
    const auto power = (20'000LL + 14LL * (approach.meters + ride.meters))
                     * model.consumption * traffic.power * (100 - 12 * car.upgrades[Battery]);
    q.energy = static_cast<int>((power + scale - 1) / scale);

    const Tier tier = order.tier;
    int satisfaction = 94;
    for (const auto wish : person.wishes) satisfaction += has(model.specialty, wish) ? 4 : -3;
    if (q.energy > car.battery) {
        q.risks.emplace_back("Не хватит заряда · нужно " + std::to_string(q.energy) + "%");
    } else if (car.battery - q.energy < 7) {
        q.risks.emplace_back("Малый запас заряда");
    }
    if (model.tier < tier) {
        satisfaction -= (tier - model.tier) * 11;
        q.risks.emplace_back("Класс ниже · до " + std::to_string(maxPayout(order, car)) + " ₽");
    } else if (model.tier > tier) {
        satisfaction += 3;
    }
    if (q.pickup > order.promised) {
        const int late = (q.pickup - order.promised) / 2;
        const int urgency = 1 + tier + (has(person.wishes, Hurry) ? 1 : 0);
        satisfaction -= std::min(25, late * urgency);
        q.risks.emplace_back("Подача позже на " + std::to_string(late) + " мин");
    }
    const int cleanTarget = has(person.wishes, Clean) ? 92 : cleanFloor[tier];
    if (car.clean < cleanTarget) {
        satisfaction -= (cleanTarget - car.clean + 1) / 2;
        q.risks.emplace_back("Нужна уборка");
    }
    if (car.health < healthFloor[tier]) {
        satisfaction -= (healthFloor[tier] - car.health + 2) / 3;
        q.risks.emplace_back(car.health - wearAfterRide(q.energy, car) <= kBrokenAt
            ? "После рейса потребуется ремонт" : "Сильный износ");
    }
    if (comfort(car) < comfortFloor[tier]) {
        satisfaction -= (comfortFloor[tier] - comfort(car) + 1) / 2;
        q.risks.emplace_back("Низкий комфорт");
    }
    if (has(person.wishes, Pet) && !has(model.specialty, Pet))
        q.risks.emplace_back("Салон без защиты от шерсти");
    q.satisfaction = q.energy > car.battery ? 0 : std::clamp(satisfaction, 0, 100);
    return q;
}

std::string Game::assign(int orderId, int carId) {
    auto* car = findCar(carId);
    if (!car) return "Такой машины нет в парке.";
    const int index = orderIndex(orderId);
    if (index < 0) return "Этот заказ уже закрыт.";
    auto& order = s_.orders[index];
    const auto q = quote(order, *car);
    if (!q.error.empty()) return q.error;
    order.car = carId;
    order.context.model = car->model;
    order.assigned = s_.tick;
    order.pickup = s_.tick + q.pickup;
    order.duration = q.ride;
    order.finish = order.pickup + q.ride;
    order.energy = q.energy;
    order.satisfaction = q.satisfaction;
    if (!order.context.memory.rides || roll(100) < 25 + 3 * level()) {
        // Stagger the introductory arcs even when all four cars leave on pause.
        constexpr std::array<int, 4> introOffsets{6, 12, 8, 17};
        const int offset = order.id < 1052 ? introOffsets[order.id - 1048] : 1 + roll(std::max(1, q.ride / 2));
        order.incidentAt = order.pickup + std::min(q.ride - 1, offset);
    }
    car->status = ToPickup;
    car->order = order.id;
    car->since = s_.tick;
    car->until = order.pickup;
    log(Radio, models()[car->model].name, carLine(car->model, Mood::Assigned, order.id), carId, order.id);
    return {};
}

std::string Game::cancel(int orderId) {
    const int index = orderIndex(orderId);
    if (index < 0) return "Этот заказ уже закрыт.";
    const bool waiting = s_.orders[index].car == 0;
    if (waiting) {
        finishOrder(index, Rejected, "Заявка отклонена без штрафа.");
        s_.nextSpawn = std::min(s_.nextSpawn, s_.tick + 5);
    } else {
        finishOrder(index, Cancelled, "Заказ отменён диспетчером.");
    }
    settleIfReady();
    return {};
}

std::string Game::reply(int orderId, int choice) {
    const int index = orderIndex(orderId);
    if (index < 0) return "Этот заказ уже закрыт.";
    auto error = decide(index, choice, false);
    settleIfReady();
    return error;
}

std::string Game::decide(std::size_t index, int choice, bool automatic) {
    auto& order = s_.orders[index];
    if (order.decisionDue < 0) return "Вопрос уже решён.";
    const auto situation = story(order.context, order.previousChoice);
    auto& car = *findCar(order.car);
    const int remaining = order.energy - energySpent(order, s_.tick);
    if (automatic) {
        const auto available = [&](int i) {
            if (i < 0 || i >= static_cast<int>(situation.choices.size())) return false;
            const auto& effect = situation.choices[i].effect;
            return effect.cash >= 0 && car.battery - effect.energy >= remaining &&
                   car.health - effect.wear > kBrokenAt;
        };
        choice = situation.autonomous;
        // The driver can overrule its personality to protect the reserve.
        // A dispatcher may deliberately take a risk, an unattended car won't.
        if (!available(choice)) {
            choice = 0;
            while (choice < static_cast<int>(situation.choices.size()) && !available(choice)) ++choice;
            if (!available(choice)) {
                order.decisionDue = -1;
                order.satisfaction = std::max(0, order.satisfaction - 10);
                log(Resolved, "Запрос отклонён", "Машина бережёт ресурсы для поездки.", order.car, order.id);
                return {};
            }
        }
    }
    if (choice < 0 || choice >= static_cast<int>(situation.choices.size())) return "Такого ответа нет.";
    const auto& answer = situation.choices[choice];
    const auto& effect = answer.effect;
    if (effect.cash < -s_.cash) return "Недостаточно денег. Выберите другой ответ.";

    order.lastChoice = choice;
    order.decisionDue = -1;
    if (!automatic) {
        ++s_.report.answered;
        gainExperience(1);
    }
    if (effect.cash < 0) debit(-effect.cash, &Report::other);
    else if (effect.cash > 0) credit(effect.cash, &Report::extra);
    order.satisfaction = std::clamp(order.satisfaction + effect.satisfaction, 0, 100);
    const bool exhausted = effect.energy > car.battery;
    car.battery = std::max(0, car.battery - effect.energy);
    car.health = std::max(0, car.health - effect.wear);
    car.clean = std::max(0, car.clean - effect.dirt);
    order.finish += 2 * effect.minutes;
    if (answer.followUp && order.previousChoice < 0) {
        order.previousChoice = choice;
        order.incidentAt = s_.tick + 4;
        order.finish = std::max(order.finish, order.incidentAt + 2);
    }
    car.until = order.finish;
    log(Resolved, automatic ? models()[car.model].name + " · Автоответ" : answer.label,
        answer.outcome, car.id, order.id);
    if (car.health <= kBrokenAt || exhausted || (car.battery == 0 && remaining > 0))
        finishOrder(index, Failed, car.health <= kBrokenAt ? "Поломка в пути." : "Аккумулятор разряжен.");
    return {};
}

void Game::advanceOrder(std::size_t index) {
    auto& order = s_.orders[index];
    if (!order.car) {
        if (order.expires <= s_.tick) finishOrder(index, Expired, "Пассажир не дождался ответа.");
        return;
    }
    auto& car = *findCar(order.car);
    // Burn exactly the quoted amount over the planned driving ticks. Extra
    // stops use only the one-off costs shown on the chosen dialogue option.
    const int spent = energySpent(order, s_.tick);
    const int burn = spent - energySpent(order, s_.tick - 1);
    const bool ranDry = car.battery < burn;
    car.battery = std::max(0, car.battery - burn);
    if (ranDry || (!car.battery && spent < order.energy)) {
        finishOrder(index, Failed, "Аккумулятор разряжен.");
        return;
    }
    if (car.status == ToPickup && s_.tick >= order.pickup) {
        car.status = Driving;
        car.place = order.from;
        car.since = order.pickup;
        car.until = order.finish;
        log(Radio, models()[car.model].name, carLine(car.model, Mood::Pickup, order.id), car.id, order.id);
    }
    if (order.incidentAt == s_.tick) {
        const auto incident = story(order.context, order.previousChoice);
        order.incidentAt = -1;
        order.decisionDue = std::min(s_.tick + 18, order.finish);
        const int frustration = order.previousChoice < 0 ? 6 : 3;
        order.satisfaction = std::max(0, order.satisfaction - frustration);
        ++s_.report.incidents;
        log(Conflict, incident.title, incident.passenger, car.id, order.id);
    }
    if (order.decisionDue == s_.tick) {
        const auto count = s_.orders.size();
        decide(index, 0, true);
        if (count != s_.orders.size()) return;
    }
    if (s_.tick >= order.finish) finishOrder(index, Delivered);
}

void Game::finishOrder(std::size_t index, Outcome outcome, std::string reason) {
    auto& record = s_.records.emplace_back();
    record.order = std::move(s_.orders[index]);
    s_.orders.erase(s_.orders.begin() + static_cast<std::ptrdiff_t>(index));
    record.tick = s_.tick;
    record.outcome = outcome;
    record.review = std::move(reason);
    auto& order = record.order;
    order.incidentAt = order.decisionDue = -1;
    const auto& person = people()[order.context.person];
    if (!order.car) {
        ++s_.report.missed;
        if (!s_.closing) log(Info, person.name, record.review, 0, order.id);
        return;
    }
    auto& car = *findCar(order.car);
    const auto& model = models()[car.model];
    if (outcome == Delivered) {
        car.place = order.to;
        car.health = std::max(0, car.health - wearAfterRide(order.energy, car));
        int dirt = 5 + roll(5);
        if (has(person.wishes, Pet)) dirt += has(model.specialty, Pet) ? 2 : 10;
        car.clean = std::max(0, car.clean - (dirt * (100 - 18 * car.upgrades[Cabin]) + 50) / 100);
        settleFare(car, record);
    } else {
        ++s_.report.cancelled;
        const int penalty = cancellationCost(order);
        debit(penalty, &Report::penalties);
        record.score = outcome == Failed ? 100 : 200;
        rate(record.score);
        record.review += " Штраф " + std::to_string(penalty) + " ₽.";
        log(Warning, model.name + " · Заказ сорван", record.review, car.id, order.id);
    }

    if (car.status == Driving) {
        auto& memory = s_.memory[order.context.person];
        ++memory.rides;
        memory.lastChoice = order.previousChoice >= 0 ? order.previousChoice : order.lastChoice;
        memory.lastScore = record.score;
    }
    car.order = 0;
    car.since = s_.tick;
    car.until = 0;
    car.status = car.health <= kBrokenAt ? Broken : Idle;
    const bool warning = car.status == Broken || car.battery <= 15;
    if (warning || outcome == Delivered) {
        const auto mood = car.status == Broken ? Mood::Broken :
            car.battery <= 15 ? Mood::LowBattery :
            record.score >= 450 ? Mood::Success : Mood::Disappointed;
        log(warning ? Warning : Radio, model.name, carLine(car.model, mood, order.id), car.id, order.id);
    }
}

} // namespace orbit
