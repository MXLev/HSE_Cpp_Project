#include "city.hpp"

#include <json.hpp>

#include <algorithm>
#include <cmath>
#include <fstream>
#include <functional>
#include <limits>
#include <queue>
#include <stdexcept>
#include <utility>

namespace orbit {
namespace {
constexpr double metersPerPixel = 11.4;
constexpr double metersPerMinute = 436.0;

double distance(Point a, Point b) {
    return std::hypot(a.x - b.x, a.y - b.y);
}

// Remove nearly collinear interior vertices on long streets and curved quays.
// The maximum visual error is subpixel. Travel time uses the original length.
void simplify(const std::vector<Point>& points, std::size_t start, std::size_t end,
              std::vector<Point>& result) {
    const auto a = points[start], b = points[end];
    const auto dx = b.x - a.x, dy = b.y - a.y;
    const auto norm = dx * dx + dy * dy;
    double maxError = 0.6;
    auto split = start;
    for (auto i = start + 1; i < end; ++i) {
        const auto p = points[i];
        const double t = norm == 0 ? 0 : std::clamp(((p.x-a.x)*dx + (p.y-a.y)*dy) / norm, 0., 1.);
        const auto error = distance(p, {a.x + t*dx, a.y + t*dy});
        if (error > maxError) {
            maxError = error;
            split = i;
        }
    }
    if (split != start) {
        simplify(points, start, split, result);
        simplify(points, split, end, result);
    } else {
        result.push_back(b);
    }
}
} // namespace

City::City(const std::filesystem::path& assets) {
    std::ifstream input(assets / "city.json", std::ios::binary);
    if (!input) throw std::runtime_error("Не найдена дорожная сеть города.");
    const auto data = nlohmann::json::parse(input);
    std::vector<Point> vertices;
    for (const auto& xy : data.at("nodes")) {
        vertices.push_back({xy.at(0), xy.at(1)});
    }

    using Edge = std::pair<double, std::size_t>; // length, destination
    std::vector<std::vector<Edge>> edges(vertices.size());
    for (const auto& edge : data.at("edges")) {
        const auto a = edge.at(0).get<std::size_t>(), b = edge.at(1).get<std::size_t>();
        const auto length = distance(vertices.at(a), vertices.at(b));
        edges[a].emplace_back(length, b);
        edges[b].emplace_back(length, a);
    }

    std::vector<std::size_t> addresses;
    for (const auto& site : data.at("places")) {
        const auto at = site.at("node").get<std::size_t>();
        addresses.push_back(at);
        places_.push_back({site.at("name"), site.at("district"), site.at("level"), vertices.at(at)});
    }
    if (addresses.size() < 16 || addresses.size() > 100)
        throw std::runtime_error("Неверное число адресов на карте.");

    // Dijkstra from each dispatch address, not every junction. All vehicles
    // share this table for the entire session, including after loading a save.
    for (const auto origin : addresses) {
        std::vector<double> dist(vertices.size(), std::numeric_limits<double>::infinity());
        std::vector<std::size_t> previous(vertices.size());
        std::priority_queue<Edge, std::vector<Edge>, std::greater<>> queue;
        dist[origin] = 0;
        queue.emplace(0, origin);
        while (!queue.empty()) {
            const auto [length, node] = queue.top();
            queue.pop();
            if (length > dist[node]) continue;
            for (const auto& [weight, next] : edges[node]) {
                if (length + weight >= dist[next]) continue;
                previous[next] = node;
                dist[next] = length + weight;
                queue.emplace(dist[next], next);
            }
        }
        auto& table = paths_.emplace_back();
        for (auto dest : addresses) {
            if (!std::isfinite(dist[dest])) throw std::runtime_error("Изолированный адрес на карте.");
            std::vector<Point> points{vertices[dest]};
            for (auto at = dest; at != origin;) {
                at = previous[at];
                points.push_back(vertices[at]);
            }
            std::reverse(points.begin(), points.end());
            const int meters = static_cast<int>(std::lround(dist[dest] * metersPerPixel));
            const int minutes = static_cast<int>(std::ceil(meters / metersPerMinute));
            auto& out = table.emplace_back(Route{meters, minutes, {points.front()}});
            if (points.size() > 1) simplify(points, 0, points.size() - 1, out.points);
        }
    }
}
} // namespace orbit
