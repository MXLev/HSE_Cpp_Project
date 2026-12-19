#pragma once

#include <filesystem>
#include <string>
#include <vector>

namespace orbit {

struct Point {
    double x = 0, y = 0;
};
struct Place {
    std::string name;
    int district;
    int level;
    Point point;
};
struct Route {
    int meters;
    int minutes; // base driving time
    std::vector<Point> points;
};

// All addresses are vertices in a fixed road network. Indices are stable save IDs.
// Routes are precomputed once per city so the dispatch loop can quote in O(1).
class City {
public:
    explicit City(const std::filesystem::path& assets);
    const std::vector<Place>& places() const noexcept { return places_; }
    const Route& route(int from, int to) const { return paths_.at(from).at(to); }

private:
    std::vector<Place> places_;
    std::vector<std::vector<Route>> paths_;
};

} // namespace orbit
