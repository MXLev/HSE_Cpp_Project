#pragma once

#include <array>
#include <string>
#include <vector>

namespace orbit {

// Stable indices are shared by the save format and the offline portrait atlases.
inline constexpr int kPersonCount = 16;
inline constexpr int kModelCount = 9;
enum Tier { Economy = 0, Comfort = 1, Business = 2 };
enum Wish { Quiet, Cool, Music, Smooth, Hurry, Space, Clean, Chat, Warm, Pet, WishCount };

struct Person {
    std::string name;                 // e.g. Макс К.
    std::string archetype;            // short label for the passenger profile
    int rating;                       // 100..500, a passenger rating, not our fleet's
    Tier tier;
    std::array<Wish, 2> wishes;
    int patience;                     // preferred pickup time, 4..15 game minutes
    int level;                        // unlocked at dispatcher level 1..5
};

struct Model {
    std::string name;
    Tier tier;
    std::string personality;          // 1-3 words
    std::string bio;                  // 1 short sentence
    std::array<Wish, 3> specialty;
    int comfort;                      // 0..100
    int speed;                        // % of base speed, 85..120
    int consumption;                  // % of base energy usage, 75..120
    int level;                        // unlocked at level 1..5
    int cost;                         // purchase price, roubles
};

const std::array<Person, kPersonCount>& people();
const std::array<Model, kModelCount>& models();

struct Memory {
    int rides = 0;
    int lastChoice = -1;
    int lastScore = 0;                // 100..500, 0 for never met
};

// Snapshot at order creation. Stories are deterministic functions of this value
// so the same question survives save/load even if another order has finished.
struct Context {
    int person = 0;
    int model = 0;
    int shift = 1;
    int variant = 0;
    Memory memory;
};

struct Effect {
    int satisfaction = 0;             // points in 0..100, typically -12..+12
    int cash = 0;                     // instant change in roubles, e.g. -90..+120
    int minutes = 0;                  // extra journey minutes, 0..8
    int energy = 0;                   // extra battery consumed, 0..10
    int wear = 0;                     // extra damage, 0..10
    int dirt = 0;                     // extra dirt, 0..20
};

struct Choice {
    std::string label;                // active verb, short
    std::string outcome;              // response after choosing
    Effect effect;
    bool followUp = false;            // later in the same trip
};

struct Story {
    std::string title;                // compact, 2..5 words
    std::string passenger;            // line of dialogue
    std::string car;                  // NPC reaction
    std::vector<Choice> choices;      // 2..3
    int autonomous = 0;               // fallback chosen by this car after timeout
};

// A compact transcript from the passenger's previous ride. This is derived
// from Memory, so old saves need no additional data or migration.
struct LastEncounter {
    std::string title, decision, outcome;
};
LastEncounter lastEncounter(int person, const Memory& memory);

enum class Mood { Assigned, Pickup, Success, Disappointed, LowBattery, Broken, Serviced, Upgrade };

std::string requestLine(const Context& context); // request in the order, before assignment
Story story(const Context& context, int previousChoice = -1); // -1 initial, else follow-up
std::string review(const Context& context, int score); // score 100..500
std::string carLine(int model, Mood event, int variant);

} // namespace orbit
