#include "lattice.h"
#include <cstdlib>
#include <cstring>

extern "C" {

int raster(double *mesh, int count, int axis, int *ids) {
  try {
    project(mesh, count, axis, ids);
    return 0;
  } catch (const std::invalid_argument &) {
    return 1;
  }
}

int solve(double *mesh, int count, float *field, float *pressure) {
  try {
    flow(mesh, count, field, pressure);
    return 0;
  } catch (const std::invalid_argument &) {
    return 1;
  }
}

int voxelize(double *mesh, int count, unsigned char *output) {
  try {
    auto fluid = mask<nx, ny, 10>(mesh, count);
    std::memcpy(output, fluid.data(), fluid.size());
    return 0;
  } catch (const std::invalid_argument &) {
    return 1;
  }
}

void collision(float *populations, int count) {
  for (int i = 0; i < count; ++i) {
    Pop f{};
    std::memcpy(f.data(), populations + i * 19, sizeof(f));
    collide(f, 1, speed, 0, 0, omega);
    std::memcpy(populations + i * 19, f.data(), sizeof(f));
  }
}

}
