#include "game.hpp"

#include <algorithm>
#include <array>
#include <iostream>
#include <set>
#include <stdexcept>
#include <string>

namespace {

using namespace orbit;

void check(bool valid, const std::string& context) {
    if (!valid) throw std::runtime_error(context);
}

// Display budgets count Unicode code points, not bytes of Cyrillic text.
void textFits(const std::string& text, int limit) {
    auto length = std::count_if(text.begin(), text.end(),
        [](unsigned char ch) { return (ch & 0xC0) != 0x80; });
    check(!text.empty() && length <= limit && text.find_first_of("\t\r\n") == std::string::npos,
          "Empty or oversized line: " + text);
}

using Metrics = std::array<int, 6>;

Metrics benefits(const Effect& e) {
    check(e.satisfaction >= -20 && e.satisfaction <= 20 && e.cash >= -200 && e.cash <= 200 &&
          e.minutes >= 0 && e.minutes <= 8 && e.energy >= 0 && e.energy <= 10 &&
          e.wear >= 0 && e.wear <= 10 && e.dirt >= 0 && e.dirt <= 20, "Effect outside range");
    return {e.satisfaction, e.cash, -e.minutes, -e.energy, -e.wear, -e.dirt};
}

void checkScene(const Story& scene, bool sequel) {
    textFits(scene.title, 38);
    textFits(scene.passenger, 105);
    textFits(scene.car, 105);
    check(scene.choices.size() == (sequel ? 2 : 3), scene.title);
    check(scene.choices.at(scene.autonomous).effect.cash >= 0, "Paid timeout: " + scene.title);

    check(std::any_of(scene.choices.begin(), scene.choices.end(), [](const Choice& choice) {
        const auto& cost = choice.effect;
        return cost.cash >= 0 && cost.energy == 0 && cost.wear == 0;
    }), "No safe alternative on an empty wallet and minimum charge: " + scene.title);

    std::set<std::string> labels, outcomes;
    for (const auto& option : scene.choices) {
        textFits(option.label, 38);
        textFits(option.outcome, 90);
        check(labels.insert(option.label).second && outcomes.insert(option.outcome).second,
              "Duplicate option or outcome: " + scene.title);
        check(!sequel || !option.followUp, "Unbounded dialogue: " + scene.title);

        // A meaningful trade-off must survive even without its narrative reward.
        // No other option can be at least as good in every immediate dimension.
        const auto a = benefits(option.effect);
        check(a != Metrics{}, "Cosmetic choice: " + option.label);
        for (const auto& other : scene.choices) {
            if (&other == &option) continue;
            const auto b = benefits(other.effect);
            bool improves = false;
            for (std::size_t k = 0; k < a.size(); ++k) improves |= a[k] > b[k];
            check(improves, "Dominated choice: " + option.label);
        }
    }
}

void checkPeople() {
    std::set<std::string> names;
    std::array<int, 5> unlocks{};
    std::set<Tier> tiers;
    for (const auto& person : people()) {
        textFits(person.name, 20);
        textFits(person.archetype, 24);
        check(names.insert(person.name).second, "Duplicate passenger: " + person.name);
        check(person.rating >= 100 && person.rating <= 500 && person.wishes[0] != person.wishes[1] &&
              person.patience >= 4 && person.patience <= 15, person.name);
        for (const auto wish : person.wishes) check(wish >= Quiet && wish < WishCount, person.name);
        ++unlocks.at(person.level - 1);
        tiers.insert(person.tier);
    }
    check(unlocks == std::array<int, 5>{10, 2, 2, 1, 1}, "Passenger progression");
    check(tiers.size() == 3 && people()[0].tier == Comfort && people()[1].tier == Economy &&
          people()[2].tier == Business, "Starting tariffs");
    check(people()[0].wishes == std::array<Wish, 2>{Quiet, Cool}, "Introductory passenger");
}

void checkModels() {
    std::set<std::string> names, lines;
    std::set<Wish> allSkills;
    for (int i = 0; i < kModelCount; ++i) {
        const auto& model = models().at(i);
        check(names.insert(model.name).second, "Duplicate model: " + model.name);
        check(model.level >= 1 && model.level <= 5 && model.cost > 0 &&
              model.speed >= 85 && model.speed <= 120 && model.consumption >= 75 &&
              model.consumption <= 120 && model.comfort >= 0 && model.comfort <= 100, model.name);
        std::set<Wish> skills(model.specialty.begin(), model.specialty.end());
        check(skills.size() == model.specialty.size(), "Repeated speciality: " + model.name);
        allSkills.insert(skills.begin(), skills.end());
        for (int event = 0; event <= static_cast<int>(Mood::Upgrade); ++event) {
            for (int variant = 0; variant < 3; ++variant) {
                auto mood = static_cast<Mood>(event);
                const auto line = carLine(i, mood, variant);
                textFits(line, 90);
                check(lines.insert(line).second, "Duplicate radio line: " + line);
                check(line == carLine(i, mood, variant), "Unstable radio text");
            }
        }
    }
    for (int wish = 0; wish < WishCount; ++wish)
        check(allSkills.count(static_cast<Wish>(wish)) == 1, "Unserviceable passenger wish");
}

void checkStories() {
    std::set<std::string> titles, recalls;
    std::array<std::string, kModelCount> strategies;
    int primary = 0, followUps = 0;

    for (int p = 0; p < kPersonCount; ++p) {
        for (int ride = 0; ride < 3; ++ride) {
            Context c{p, 0, 1, 0, {ride, -1, 0}};
            const auto intro = requestLine(c);
            textFits(intro, 70);
            const auto first = story(c);
            ++primary;
            check(titles.insert(first.title).second, "Duplicate episode: " + first.title);

            // Replay every choice as the remembered decision on the next visit.
            // Skipping an encounter must not claim any of those outcomes.
            auto next = c;
            next.memory = {ride + 1, -1, 470};
            const auto skipped = requestLine(next);
            check(lastEncounter(p, next.memory).title.empty(), "Invented a past conversation");
            for (int i = 0; i < 3; ++i) {
                next.memory.lastChoice = i;
                const auto past = lastEncounter(p, next.memory);
                check(past.title == first.title && past.decision == first.choices[i].label &&
                      past.outcome == first.choices[i].outcome, "Wrong passenger transcript");
                const auto line = requestLine(next);
                textFits(line, 70);
                check(line != skipped && recalls.insert(line).second, "Invalid recollection: " + line);
                if (first.choices[i].followUp) {
                    const auto sequel = story(c, i);
                    check(titles.insert(sequel.title).second, "Duplicate follow-up: " + sequel.title);
                    ++followUps;
                } else {
                    bool rejected = false;
                    try { (void)story(c, i); }
                    catch (const std::invalid_argument&) { rejected = true; }
                    check(rejected, "Unreachable continuation accepted: " + first.title);
                }
            }
            next.memory.lastScore = 325;
            textFits(requestLine(next), 70);
            check(requestLine(next) != skipped, "Lost impression of failed service");
            std::set<std::string> feedback;
            for (int score : {240, 410, 476}) {
                const auto line = review(c, score);
                textFits(line, 100);
                check(feedback.insert(line).second, "Rating not reflected in review: " + line);
            }

            std::set<std::string> reactions;
            for (int m = 0; m < kModelCount; ++m) {
                c.model = m;
                auto scene = story(c);
                checkScene(scene, false);
                reactions.insert(scene.car);
                check(scene.title == first.title && scene.passenger == first.passenger &&
                      requestLine(c) == intro, "Dispatch changed the passenger");
                strategies[m] += std::to_string(scene.autonomous);
                for (int i = 0; i < 3; ++i) {
                    check(scene.choices[i].followUp == first.choices[i].followUp,
                          "Unstable branch: " + scene.title);
                    if (scene.choices[i].followUp) checkScene(story(c, i), true);
                }
            }
            check(reactions.size() > 1, "No response to vehicle speciality: " + first.title);
        }
    }
    auto profiles = std::set<std::string>(strategies.begin(), strategies.end());
    check(profiles.size() == kModelCount, "Two autopilots behave identically");
    check(primary == 48 && followUps >= kPersonCount, "Insufficient story coverage");
    std::cout << primary << " episodes, " << followUps << " follow-ups, " << recalls.size()
              << " recollections, " << profiles.size() << " decision profiles\n";
}

// Start a single booking at the same two real addresses in every test. Change
// only the cast, the previous visit, the reserve and the incident trigger.
void stageTrip(Game& game, int person, int visit, int model, bool minimum) {
    auto state = game.state();
    state.orders.resize(1);
    state.cars.resize(1);
    auto& order = state.orders.front();
    order.context.person = person;
    order.context.memory = {visit, -1, visit ? 480 : 0};
    order.tier = people()[person].tier;
    state.memory[person] = order.context.memory;
    auto& car = state.cars.front();
    car.model = model;
    if (minimum) {
        state.report.opening = state.cash = 0;
        car.health = kBrokenAt + 1;
        car.battery = game.quote(order, car).energy;
    }
    const auto cast = people()[person].name + " / " + models()[model].name;
    check(game.restore(state), "Initial state invalid: " + cast);
    check(game.assign(order.id, car.id).empty(), "Assignment failed: " + cast);
    check(game.closeShift().empty(), "Cannot close intake: " + cast);
    auto assigned = game.state();
    assigned.orders.front().incidentAt = assigned.orders.front().pickup + 1;
    check(game.restore(assigned), "Invalid question trigger: " + cast);
}

void advanceToQuestion(Game& game) {
    const auto& s = game.state();
    while (!s.done && s.tick < kShiftTicks && s.orders.at(0).decisionDue < 0) game.step();
    check(s.done || s.orders.at(0).decisionDue >= 0, "Question or payment stalled");
}

struct Coverage {
    int actions = 0;
    int trips = 0;
    int automatic = 0;
};

// Branch from a restored game for each available answer. Every path checks
// actual costs, changes to the car, completed fare, memory and restoreability.
void playBranches(Game& game, Coverage& run) {
    const auto before = game.state();
    const auto& order = before.orders.at(0);
    const auto scene = story(order.context, order.previousChoice);
    for (std::size_t i = 0; i < scene.choices.size(); ++i) {
        const auto& response = scene.choices.at(i);
        const auto& effect = response.effect;
        check(game.restore(before), "Question cannot be restored: " + scene.title);
        check(game.reply(order.id, static_cast<int>(i)).empty(), response.label);
        const auto& after = game.state();
        const auto& car = after.cars.at(0);
        const auto& previous = before.cars.at(0);
        check(after.cash == before.cash + effect.cash && car.battery == previous.battery - effect.energy &&
              car.clean == previous.clean - effect.dirt && car.health == previous.health - effect.wear &&
              after.orders.at(0).finish == order.finish + 2 * effect.minutes &&
              after.orders.at(0).satisfaction == std::clamp(order.satisfaction + effect.satisfaction, 0, 100),
              "Written and applied effects differ: " + response.label);
        ++run.actions;
        advanceToQuestion(game);
        if (response.followUp) {
            check(!after.done && after.orders.at(0).previousChoice == static_cast<int>(i),
                  "Missing second question after " + response.label);
            playBranches(game, run);
        } else {
            check(after.done && after.report.rides == 1 && after.report.cancelled == 0,
                  "Trip not finished: " + response.label);
            const auto& saved = after.memory.at(order.context.person);
            const int expected = order.previousChoice >= 0 ? order.previousChoice : static_cast<int>(i);
            check(saved.lastChoice == expected && saved.rides == order.context.memory.rides + 1 &&
                  saved.lastScore == after.records.at(0).score, "Wrong recollection: " + response.label);
            check(game.restore(after), "Final report cannot be restored: " + response.label);
            ++run.trips;
        }
    }
}

void checkTripMatrix(const City& city) {
    Coverage run;
    for (int person = 0; person < kPersonCount; ++person) {
        for (int visit = 0; visit < 3; ++visit) {
            for (int model = 0; model < kModelCount; ++model) {
                Game manual(city);
                stageTrip(manual, person, visit, model, false);
                advanceToQuestion(manual);
                playBranches(manual, run);

                Game timeout(city);
                stageTrip(timeout, person, visit, model, true);
                const auto& s = timeout.state();
                while (!s.done && s.tick < kShiftTicks) timeout.step();
                check(s.done && s.report.rides == 1 && s.report.answered == 0 &&
                      s.cars.front().battery == 0 && s.memory[person].lastChoice >= 0,
                      "Unsafe automatic response: " + people()[person].name + " / " + models()[model].name);
                ++run.automatic;
            }
        }
    }
    std::cout << run.actions << " applied responses, " << run.trips << " completed manual paths, "
              << run.automatic << " zero-reserve timeout paths\n";
}

} // namespace

int main(int argc, char** argv) try {
    checkPeople();
    checkModels();
    checkStories();
    check(argc == 2, "Pass the path to the assets directory");
    checkTripMatrix(City(argv[1]));
    return 0;
} catch (const std::exception& e) {
    std::cerr << "Character test failed: " << e.what() << '\n';
    return 1;
}
