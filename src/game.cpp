#include "game.hpp"

#include <algorithm>
#include <cstdlib>
#include <stdexcept>
#include <utility>

namespace orbit {
namespace {
constexpr std::array<int, kMaxLevel> thresholds{0, 140, 360, 700, 1150};
constexpr std::array<const char*, kMaxLevel> ranks{
    "Стажёр", "Оператор", "Координатор", "Стратег", "Архитектор"
};
} // namespace

Game::Game(const City& city, std::uint32_t seed) : city_(city) {
    if (city_.places().size() < 16) throw std::invalid_argument("Incomplete city");
    newGame(seed);
}

// xorshift32: the save only needs one non-zero integer for deterministic replay
// across Apple Clang and other implementations of the C++ standard library.
int Game::roll(int limit) {
    auto& x = s_.rng;
    x ^= x << 13;
    x ^= x >> 17;
    x ^= x << 5;
    return static_cast<int>((std::uint64_t{x} * limit) >> 32);
}

Car* Game::findCar(int id) {
    if (id < 1 || id > static_cast<int>(s_.cars.size())) return nullptr;
    return &s_.cars[id - 1];  // Permanent, one-based IDs. Cars never leave this fleet.
}

int Game::orderIndex(int id) const {
    auto it = std::find_if(s_.orders.begin(), s_.orders.end(), [id](const Order& o) {
        return o.id == id;
    });
    return it == s_.orders.end() ? -1 : static_cast<int>(it - s_.orders.begin());
}

void Game::log(EventType type, std::string title, std::string text, int car, int order) {
    if (s_.log.size() >= kMaxLog) s_.log.erase(s_.log.begin());
    s_.log.push_back({s_.nextEntry++, s_.tick, type, car, order, std::move(title), std::move(text)});
}

int Game::level() const {
    return static_cast<int>(std::upper_bound(thresholds.begin(), thresholds.end(), s_.xp) - thresholds.begin());
}

int Game::xpFor(int level) {
    return thresholds[std::clamp(level, 1, kMaxLevel) - 1];
}

std::string Game::rank(int level) {
    return ranks[std::clamp(level, 1, kMaxLevel) - 1];
}

void Game::gainExperience(int amount) {
    const int oldLevel = level();
    s_.xp += amount;
    s_.report.endXP = s_.xp;
    if (level() > oldLevel) {
        constexpr std::array<const char*, kMaxLevel> unlocks{
            "", "Новые пассажиры и Mint в каталоге.", "Открыты Aura и новые маршруты.",
            "На линии новые пассажиры. В каталоге появился Phantom.",
            "Теперь на связи все постоянные пассажиры. Доступен весь город."
        };
        log(Milestone, "Уровень " + std::to_string(level()) + " · " + rank(level()), unlocks[level() - 1]);
    }
}

void Game::rate(int score) {
    // Smooth small fluctuations without losing the last few points to rounding.
    const int diff = score - s_.rating;
    if (diff != 0) s_.rating += (diff > 0 ? 1 : -1) * std::max(1, (std::abs(diff) + 6) / 12);
    s_.report.endRating = s_.rating;
}

Game::Conditions Game::conditions(int tick) const {
    if (tick >= kShiftTicks)
        return {"Приём завершён", "Машины заканчивают поездки и обслуживание.", kShiftTicks};
    if (tick < 80)
        return {"Свободные дороги", "В 18:40 начнётся час пик. Проверьте заряд машин экономкласса.", 80};
    if (tick < 220)
        return {"Час пик", "Эконом +25%. Новые заказы приходят чаще, дорога занимает на 20% больше времени.",
                220, {125, 100, 100}, 120, 100, 125};
    if (tick < 380) {
        switch ((s_.shift - 1) % 4) {
        case 0:
            return {"После работы", "Комфорт +30%. Офисы закрываются, заказы приходят чаще.",
                    380, {100, 130, 100}, 100, 100, 115};
        case 1:
            return {"Ливень", "Все тарифы +20%. Поездки на 15% дольше и требуют на 25% больше заряда.",
                    380, {120, 120, 120}, 115, 125, 120};
        case 2:
            return {"Кинофестиваль", "Бизнес +40%. Из-за перекрытий все поездки на 10% дольше.",
                    380, {100, 100, 140}, 110, 100, 115};
        default:
            return {"Сбой в метро", "Эконом +40%. Общественный транспорт взял паузу, спрос вырос.",
                    380, {140, 100, 100}, 100, 100, 150};
        }
    }
    return {"Поздний сеанс", "Бизнес +25%. В 22:00 приём заявок закроется, начатые поездки продолжатся.",
            kShiftTicks, {100, 100, 125}};
}

CityEvent Game::cityEvent() const {
    if (s_.done) return {"Смена завершена", "Итоги уже в отчёте.", s_.tick};
    const auto c = conditions(s_.closing ? kShiftTicks : s_.tick);
    return {c.title, c.description, c.until};
}

void Game::newGame(std::uint32_t seed) {
    s_ = GameState{};
    s_.rng = seed ? seed : 1;
    s_.cash = 12480;
    s_.cars = {
        {1, 0,  8, 86, 96, 98},
        {2, 1,  9, 67, 89, 87},
        {3, 2, 10, 34, 81, 76},
        {4, 3, 11, 77, 92, 93},
        {5, 4, 12, 57, 79, 84},
        {6, 6, 13, 91, 97, 96}
    };
    startShift();
}

void Game::startShift() {
    s_.tick = 0;
    s_.closing = s_.done = false;
    s_.log.clear();
    s_.records.clear();
    s_.orders.clear();
    s_.report = Report{};
    auto& report = s_.report;
    report.shift = s_.shift;
    report.opening = s_.cash;
    report.startRating = report.endRating = s_.rating;
    report.startXP = report.endXP = s_.xp;
    const int difficulty = level() - 1;
    switch ((s_.shift - 1) % 3) {
    case 0:
        report.goal = "Доход за смену";
        report.target = 6000 + 2400 * difficulty;
        break;
    case 1:
        report.goal = "Поездки с оценкой от 4,50";
        report.target = 6 + 2 * difficulty;
        break;
    default:
        report.goal = "Завершённые поездки";
        report.target = 10 + 3 * difficulty;
        break;
    }
    report.reward = 1200 + 350 * difficulty;
    if (s_.shift == 1) {
        log(Info, "ИИ-диспетчер в сети", "Первая подача запустит часы. Успейте выполнить план к концу смены.");
        constexpr std::array<int, 4> patience{84, 67, 95, 78};
        for (int i = 0; i < 4; ++i) createOrder(i, 2 * i, 2 * i + 1, 0, patience[i]);
    } else {
        const bool productive = s_.history.back().rides > 0;
        for (auto& car : s_.cars) {
            car.since = 0;
            car.battery = productive ? std::min(100, car.battery + 20) : std::max(20, car.battery);
        }
        log(Info, "Ночная стоянка", productive
            ? "Каждая машина получила до 20% заряда. Износ и чистота сохранились."
            : "После смены без поездок стоянка гарантирует только 20% заряда.");
        // A bad shift must never turn into a permanent soft-lock. At least one
        // vehicle can always earn the first fare even with an empty wallet.
        if (std::none_of(s_.cars.begin(), s_.cars.end(), [](const Car& c) { return c.status == Idle; })) {
            Car& car = s_.cars.front();
            car.health = 60;
            car.battery = 100;
            car.status = Idle;
            log(ServiceDone, "Страховой ремонт", "Весь парк простаивал. Страховка вернула первую машину на линию.", car.id);
        }
        for (int i = 0; i < 4; ++i) spawn();
    }
    s_.nextSpawn = 20;
}

void Game::step() {
    if (s_.done) return;
    ++s_.tick;
    if (!s_.closing) {
        if (s_.tick >= kShiftTicks) {
            closeShift();
            if (s_.done) return;
        } else if (s_.tick == conditions(s_.tick - 1).until) {
            const auto c = conditions(s_.tick);
            log(Info, c.title, c.description);
        }
    }
    for (auto& car : s_.cars) {
        if (car.status >= Charging && car.status <= Repairing && car.until <= s_.tick)
            finishService(car);
    }
    // A decision, expiry or ride can remove its own order. Keep the next
    // element at the current index, including when many timers fire together.
    for (std::size_t i = 0; i < s_.orders.size();) {
        const auto count = s_.orders.size();
        advanceOrder(i);
        if (s_.orders.size() == count) ++i;
    }
    if (!s_.closing && s_.tick >= s_.nextSpawn) spawn();
    settleIfReady();
}

std::string Game::closeShift() {
    if (s_.closing) return "Приём заказов уже завершён.";
    s_.closing = true;
    for (std::size_t i = 0; i < s_.orders.size();) {
        if (s_.orders[i].car == 0) finishOrder(i, Expired, "Смена закрыта до назначения машины.");
        else ++i;
    }
    log(Info, "Приём заказов завершён", "Отчёт появится после всех поездок и обслуживания.");
    settleIfReady();
    return {};
}

void Game::settleIfReady() {
    if (!s_.closing || s_.done || !s_.orders.empty()) return;
    if (std::any_of(s_.cars.begin(), s_.cars.end(), [](const Car& car) {
            return car.status != Idle && car.status != Broken;
        })) return;
    s_.done = true;
    if (s_.report.progress >= s_.report.target) {
        credit(s_.report.reward, &Report::bonus);
        gainExperience(35);
        log(Milestone, "План выполнен", "Премия " + std::to_string(s_.report.reward) + " ₽ и 35 очков опыта.");
    }
    log(Milestone, "Смена завершена", "Завершено поездок — " + std::to_string(s_.report.rides) + ".");
}

std::string Game::nextShift() {
    if (!s_.done) return "Сначала завершите текущую смену.";
    if (s_.history.size() >= kMaxHistory) s_.history.erase(s_.history.begin());
    s_.history.push_back(s_.report);
    ++s_.shift;
    startShift();
    return {};
}

} // namespace orbit
