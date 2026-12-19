#include "city.hpp"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <iostream>
#include <stdexcept>

int main(int argc, char** argv) try {
    if (argc != 2) throw std::runtime_error("Expected assets folder");
    const auto start = std::chrono::steady_clock::now();
    const orbit::City map(argv[1]);
    const auto ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now()-start).count();
    int longest = 0, shortest = 100000;
    const int count = static_cast<int>(map.places().size());
    for (int i = 0; i < count; ++i) for (int j = 0; j < count; ++j) {
        const auto& route = map.route(i, j);
        if (route.meters != map.route(j, i).meters) throw std::runtime_error("Asymmetric length");
        const auto a = map.places()[i].point, b = map.places()[j].point;
        if (route.points.empty() || route.points.front().x != a.x || route.points.front().y != a.y ||
            route.points.back().x != b.x || route.points.back().y != b.y)
            throw std::runtime_error("Path does not connect its stops");
        if (i == j) {
            if (route.meters != 0 || route.minutes != 0) throw std::runtime_error("Diagonal");
        } else {
            shortest = std::min(shortest, route.meters);
            longest = std::max(longest, route.meters);
            if (route.minutes <= 0 || route.meters < 1)
                throw std::runtime_error("Disconnected or duplicate address");
        }
    }
    if (map.route(8,0).minutes != 3) throw std::runtime_error("First pickup");
    std::cout << count << " addresses, " << count*count << " paths (" << shortest << ".."
              << longest << " m), loaded in " << ms << " ms\n";
    return 0;
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
