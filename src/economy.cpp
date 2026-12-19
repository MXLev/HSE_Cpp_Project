#include "game.hpp"

#include <algorithm>
#include <array>

namespace orbit {
namespace {
constexpr std::array<int, 3> cancellationFees{100, 180, 320};
constexpr std::array<int, UpgradeCount> upgradePrices{1800, 1500, 2100};
constexpr std::array<const char*, UpgradeCount> upgradeNames{"Аккумулятор", "Салон", "Мотор"};
constexpr std::array<const char*, ServiceCount> serviceNames{"Зарядка", "Уборка", "ТО", "Ремонт"};
constexpr std::array<CarStatus, ServiceCount> serviceStates{Charging, Washing, Maintenance, Repairing};

std::string requiredLevel(int level) {
    return "Откроется на уровне " + std::to_string(level) + ".";
}
} // namespace

// Trips finishing past 22:00 belong to the shift that accepted them.
Hour& Game::hour() {
    return s_.report.hours[std::min(3, s_.tick / 120)];
}

void Game::credit(int amount, int Report::*category) {
    s_.cash += amount;
    s_.report.*category += amount;
    hour().income += amount;
    updateGoal();
}

void Game::debit(int amount, int Report::*category) {
    s_.cash -= amount;
    s_.report.*category += amount;
    hour().expenses += amount;
}

void Game::updateGoal() {
    auto& r = s_.report;
    const bool reached = r.progress >= r.target;
    switch ((r.shift - 1) % 3) {
    case 0: r.progress = r.fares + r.tips + r.extra; break;
    case 1: r.progress = r.satisfied; break;
    default: r.progress = r.rides; break;
    }
    if (!reached && r.progress >= r.target)
        log(Milestone, "Цель достигнута", "В конце смены начислим премию " + std::to_string(r.reward) + " ₽.");
}

int Game::comfort(const Car& car) const {
    return std::min(100, models()[car.model].comfort + 6 * car.upgrades[Cabin]);
}

Offer Game::serviceQuote(const Car& car, Service kind) const {
    Offer offer;
    switch (kind) {
    case Charge:
        offer.cost = 30 + 2 * (100 - car.battery);
        offer.ticks = (5 + (100 - car.battery + 5) / 6) * 2;
        if (car.battery == 100) offer.error = "Аккумулятор уже заряжен.";
        break;
    case Wash:
        offer.cost = 120;
        offer.ticks = 14;
        if (car.clean == 100) offer.error = "Салон уже чистый.";
        break;
    case Maintain:
        offer.cost = 110 + 7 * (100 - car.health);
        offer.ticks = 24 + 2 * ((100 - car.health) / 5);
        if (car.health == 100) offer.error = "ТО пока не требуется.";
        break;
    case Repair:
        offer.cost = 900 + 10 * std::max(0, kBrokenAt - car.health);
        offer.ticks = 60;
        if (car.status != Broken) offer.error = "Машина исправна.";
        break;
    default:
        return {"Неизвестный вид обслуживания."};
    }
    if (s_.closing) offer.error = "Дождитесь следующей смены.";
    else if (car.status == Broken && kind != Repair) offer.error = "Сначала нужен ремонт.";
    else if (car.status != Idle && car.status != Broken) offer.error = "Машина занята.";
    else if (offer.error.empty() && s_.cash < offer.cost) offer.error = "Недостаточно денег.";
    return offer;
}

std::string Game::service(int carId, Service kind) {
    auto* car = findCar(carId);
    if (!car) return "Такой машины нет в парке.";
    const auto offer = serviceQuote(*car, kind);
    if (!offer.error.empty()) return offer.error;
    debit(offer.cost, kind == Charge ? &Report::power : &Report::service);
    car->status = serviceStates[kind];
    car->since = s_.tick;
    car->until = s_.tick + offer.ticks;
    log(Info, models()[car->model].name + " · " + serviceNames[kind],
        std::to_string(offer.ticks / 2) + " мин · −" + std::to_string(offer.cost) + " ₽", carId);
    return {};
}

void Game::finishService(Car& car) {
    switch (car.status) {
    case Charging: car.battery = 100; break;
    case Washing: car.clean = 100; break;
    case Maintenance:
    case Repairing: car.health = 100; break;
    default: return;
    }
    car.status = Idle;
    car.since = s_.tick;
    car.until = 0;
    log(ServiceDone, models()[car.model].name + " · Готово", carLine(car.model, Mood::Serviced, s_.tick), car.id);
}

Offer Game::upgradeQuote(const Car& car, Upgrade kind) const {
    if (kind < Battery || kind >= UpgradeCount) return {"Неизвестное улучшение."};
    const int next = car.upgrades[kind] + 1;
    Offer offer{"", upgradePrices[kind] * next};
    if (next > kMaxUpgrade) return {"Максимальный уровень."};
    if (s_.closing) offer.error = "Дождитесь следующей смены.";
    else if (car.status == Broken) offer.error = "Сначала нужен ремонт.";
    else if (car.status != Idle) offer.error = "Машина занята.";
    else if (next > level()) offer.error = requiredLevel(next);
    else if (s_.cash < offer.cost) offer.error = "Недостаточно денег.";
    return offer;
}

std::string Game::upgrade(int carId, Upgrade kind) {
    auto* car = findCar(carId);
    if (!car) return "Такой машины нет в парке.";
    const auto offer = upgradeQuote(*car, kind);
    if (!offer.error.empty()) return offer.error;
    debit(offer.cost, &Report::purchases);
    ++car->upgrades[kind];
    log(ServiceDone, models()[car->model].name + " · " + upgradeNames[kind],
        carLine(car->model, Mood::Upgrade, car->upgrades[kind]), carId);
    return {};
}

Offer Game::purchaseQuote(int model) const {
    if (model < 0 || model >= kModelCount) return {"Такой модели нет в каталоге."};
    const auto& spec = models()[model];
    Offer offer{"", spec.cost};
    if (s_.closing) offer.error = "Дождитесь следующей смены.";
    else if (s_.cars.size() >= kMaxCars) offer.error = "Все места в парке заняты.";
    else if (level() < spec.level) offer.error = requiredLevel(spec.level);
    else if (s_.cash < offer.cost) offer.error = "Недостаточно денег.";
    return offer;
}

std::string Game::purchase(int model) {
    auto offer = purchaseQuote(model);
    if (!offer.error.empty()) return offer.error;
    // Deliver to the least occupied available depot, retaining the relative
    // order of car IDs even when a model already exists in this fleet.
    std::vector<int> parked(city_.places().size());
    for (const auto& car : s_.cars) ++parked[car.place];
    int place = 8;
    for (int i = 0; i < static_cast<int>(parked.size()); ++i) {
        if (city_.places()[i].level <= level() && parked[i] < parked[place]) place = i;
    }
    const int id = static_cast<int>(s_.cars.size()) + 1;
    s_.cars.push_back({id, model, place});
    s_.cars.back().since = s_.tick;
    debit(offer.cost, &Report::purchases);
    log(Milestone, models()[model].name + " в парке", "Машина №" + std::to_string(id) +
        " готова к заказам. Место выдачи — " + city_.places()[place].name + ".", id);
    return {};
}

int Game::cancellationCost(const Order& order) const {
    // The operator's insurance covers an unpaid remainder. Reputation still
    // falls if a confirmed ride is cancelled with an empty wallet.
    return order.car ? std::min(s_.cash, cancellationFees[order.tier]) : 0;
}

int Game::maxPayout(const Order& order, const Car& car) const {
    constexpr std::array<int, 3> fareLimit{100, 72, 48};
    const int downgrade = std::max(0, order.tier - models()[car.model].tier);
    return order.price * fareLimit[downgrade] / 100;
}

void Game::settleFare(Car& car, Record& record) {
    auto& r = s_.report;
    auto& order = record.order;
    const auto& spec = models()[car.model];
    const int satisfaction = order.satisfaction;
    record.score = 100 + 4 * satisfaction;
    record.paid = maxPayout(order, car);
    if (satisfaction < 50) record.paid = record.paid * 45 / 100;
    else if (satisfaction < 70) record.paid = record.paid * 75 / 100;
    else if (order.tier == Business && satisfaction < 80) record.paid = record.paid * 90 / 100;
    const int trustBonus = s_.rating >= 480 ? 4 : (s_.rating >= 450 ? 2 : 0);
    const int tipRate = std::max(0, satisfaction - 85) + (satisfaction >= 95 ? order.tier * 2 : 0)
                      + (record.score >= 450 ? trustBonus : 0);
    record.tip = record.paid * tipRate / 100;
    record.review = review(order.context, record.score);

    ++car.rides;
    car.earned += record.paid + record.tip;
    ++r.rides;
    ++hour().rides;
    r.scoreSum += record.score;
    if (record.score >= 450) ++r.satisfied;
    rate(record.score);
    credit(record.paid, &Report::fares);
    credit(record.tip, &Report::tips);

    // Per-ride road access and insurance. Sending a premium car to an Economy
    // pickup improves the experience but pays the premium operating cost.
    debit(std::min(s_.cash, 30 + 18 * spec.tier + 2 * order.energy), &Report::other);
    gainExperience(6 + (record.score >= 450 ? 3 : 0) + order.tier);
    log(Payment, spec.name + " · +" + std::to_string(record.paid + record.tip) + " ₽",
        people()[order.context.person].name + " · " + record.review, car.id, order.id);
}

} // namespace orbit
