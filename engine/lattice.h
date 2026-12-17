#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <stdexcept>
#include <vector>

// Coordinates are relative to the minimum corner, in grid cells. Cast rays
// through pixel centres; the callback receives every intersection, in any
// order.
template <class Hit> void scan(const double *mesh, int count, int axis, int size, Hit hit) {
  int u = (axis + 1) % 3, v = (axis + 2) % 3;
  long long budget = 150000000;
  for (int i = 0; i < count; ++i) {
    const double *a = mesh + i * 9, *b = a + 3, *c = b + 3;
    for (int j = 0; j < 9; ++j)
      if (!(a[j] >= -1e-6 && a[j] <= size + 1e-6))
        throw std::invalid_argument("Outside grid");
    double du = b[u] - a[u], dv = b[v] - a[v], eu = c[u] - a[u],
           ev = c[v] - a[v];
    double det = du * ev - dv * eu;
    if (std::abs(det) < 1e-14)
      continue;
    auto lo = [&](int k) {
      return std::max(0, int(std::min({a[k], b[k], c[k]})));
    };
    auto hi = [&](int k) {
      return std::min(size - 1, int(std::max({a[k], b[k], c[k]})));
    };
    int x0 = lo(u), x1 = hi(u), y0 = lo(v), y1 = hi(v);
    budget -= (x1 - x0 + 1) * (y1 - y0 + 1);
    if (budget < 0)
      throw std::invalid_argument(
          "Too many overlapping faces. Simplify the STL.");
    for (int y = y0; y <= y1; ++y)
      for (int x = x0; x <= x1; ++x) {
        double p = x + .5 - a[u], q = y + .5 - a[v];
        double s = (p * ev - q * eu) / det, r = (q * du - p * dv) / det;
        if (s >= -1e-10 && r >= -1e-10 && s + r <= 1 + 1e-10)
          hit(i, x, y,
              a[axis] + s * (b[axis] - a[axis]) + r * (c[axis] - a[axis]));
      }
  }
}

inline void project(const double *mesh, int count, int axis, int *ids) {
  constexpr int n = 512;
  std::fill_n(ids, 2 * n * n, -1);
  std::vector<double> near(n * n, n + 1), far(n * n, -1);
  scan(mesh, count, axis, n, [&](int face, int y, int z, double depth) {
    int i = z * n + y;
    if (depth < near[i]) {
      near[i] = depth;
      ids[i] = face;
    }
    if (depth > far[i]) {
      far[i] = depth;
      ids[n * n + i] = face;
    }
  });
}

// D3Q19 lattice Boltzmann, BGK collision, half-way bounce-back on solid links.
// Fixed dimensionless parameters for a qualitative low-Reynolds-number study.
constexpr int nx = 84, ny = 38, nz = 38, cells = nx * ny * nz;
constexpr float speed = .065f, omega = 1.f / .59f;
struct Direction {
  int x, y, z;
};
constexpr Direction dirs[] = {{0, 0, 0},   {1, 0, 0},  {-1, 0, 0}, {0, 1, 0},
                              {0, -1, 0},  {0, 0, 1},  {0, 0, -1}, {1, 1, 0},
                              {-1, -1, 0}, {1, -1, 0}, {-1, 1, 0}, {1, 0, 1},
                              {-1, 0, -1}, {1, 0, -1}, {-1, 0, 1}, {0, 1, 1},
                              {0, -1, -1}, {0, 1, -1}, {0, -1, 1}};
using Pop = std::array<float, 19>;
inline int index3(int x, int y, int z) { return (z * ny + y) * nx + x; }
inline void collide(Pop &f, float rho, float u, float v, float w, float relax) {
  float base = 1 - 1.5f * (u * u + v * v + w * w);
  for (int k = 0; k < 19; ++k) {
    auto d = dirs[k];
    float dot = d.x * u + d.y * v + d.z * w;
    float weight = k == 0 ? 1.f / 3 : k < 7 ? 1.f / 18 : 1.f / 36;
    f[k] += relax * (weight * rho * (base + dot * (3 + 4.5f * dot)) - f[k]);
  }
}

template <int nx, int ny, int offsetX>
std::vector<unsigned char> mask(const double *mesh, int count) {
  constexpr int cells = nx * ny * ny;
  auto index3 = [](int x, int y, int z) { return (z * ny + y) * nx + x; };
  std::vector<bool> solid(cells);
  for (int a = 0; a < 3; ++a)
    scan(mesh, count, a, ny, [&](int, int u, int v, double depth) {
      int p[3];
      p[a] = std::clamp(int(depth), 0, ny - 1);
      p[(a + 1) % 3] = u;
      p[(a + 2) % 3] = v;
      solid[index3(p[0] + offsetX, p[1], p[2])] = true;
    });
  // Flood-fill exterior so sealed cavities don't show a fictitious current.
  std::vector<int> queue{0};
  std::vector<unsigned char> outside(cells);
  outside[0] = true;
  for (size_t j = 0; j < queue.size(); ++j) {
    int i = queue[j];
    for (int offset : {1, -1, nx, -nx, nx * ny, -nx * ny}) {
      int p = i + offset;
      if (p >= 0 && p < cells && !solid[p] && !outside[p]) {
        outside[p] = true;
        queue.push_back(p);
      }
    }
  }
  return outside;
}

inline void flow(const double *mesh, int count, float *result, float *pressure) {
  auto outside = mask<nx, ny, 10>(mesh, count);
  Pop inlet{};
  collide(inlet, 1, speed, 0, 0, 1);
  std::vector<Pop> f(cells, inlet), next(f);
  std::vector<std::array<int, 19>> source(cells);
  for (int z = 0; z < nz; ++z)
    for (int y = 0; y < ny; ++y)
      for (int x = 1; x < nx - 1; ++x) {
        int i = index3(x, y, z);
        for (int k = 0; k < 19; ++k) {
          auto d = dirs[k];
          int p = index3(x - d.x, (ny + y - d.y) % ny, (nz + z - d.z) % nz);
          source[i][k] = outside[p] ? p : -1;
        }
      }
  for (int step = 0; step < 500; ++step) {
    for (int row = 0; row < ny * nz; ++row) {
      int start = row * nx;
      for (int i = start + 1; i < start + nx - 1; ++i) {
        if (!outside[i])
          continue;
        Pop &g = next[i];
        float rho = 0, u = 0, v = 0, w = 0;
        for (int k = 0; k < 19; ++k) {
          int p = source[i][k];
          float h = p < 0 ? f[i][k % 2 ? k + 1 : k - 1] : f[p][k];
          g[k] = h;
          rho += h;
          u += h * dirs[k].x;
          v += h * dirs[k].y;
          w += h * dirs[k].z;
        }
        if (!(rho > .7f && rho < 1.3f))
          throw std::invalid_argument(
              "Flow unstable. Try another orientation.");
        collide(g, rho, u / rho, v / rho, w / rho, omega);
      }
      next[start + nx - 1] = next[start + nx - 2];
    }
    f.swap(next);
  }
  // Lattice cell centers, in units of inlet speed. Solids are stationary.
  for (int i = 0; i < cells; ++i) {
    float rho = 0, u = 0, v = 0, w = 0;
    for (int k = 0; k < 19; ++k) {
      float h = f[i][k];
      rho += h;
      u += h * dirs[k].x;
      v += h * dirs[k].y;
      w += h * dirs[k].z;
    }
    const float factor = outside[i] ? 1 / (rho * speed) : 0;
    result[i * 4] = u * factor;
    result[i * 4 + 1] = v * factor;
    result[i * 4 + 2] = w * factor;
    result[i * 4 + 3] = outside[i] ? 1 : 0;
    if (pressure)
      pressure[i] = outside[i] ? 2 * (rho - 1) / (3 * speed * speed) : 0;

  }
}
