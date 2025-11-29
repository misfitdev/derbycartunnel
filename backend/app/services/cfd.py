from __future__ import annotations

import io
from dataclasses import dataclass
from typing import Tuple

import numpy as np
import trimesh
from fastapi import HTTPException, status

from app.schemas.simulation import Rotation, SimulationResult


AIR_DYNAMIC_VISCOSITY = 1.81e-5  # Pa·s at 15°C


@dataclass
class MeshMetrics:
    length: float
    width: float
    height: float
    frontal_area: float
    surface_area: float
    volume: float


class SimulationError(HTTPException):
    def __init__(self, detail: str, http_status: int = status.HTTP_400_BAD_REQUEST) -> None:
        super().__init__(status_code=http_status, detail=detail)


def load_mesh(file_bytes: bytes) -> trimesh.Trimesh:
    try:
        mesh = trimesh.load(io.BytesIO(file_bytes), file_type="stl")
    except Exception as exc:  # pragma: no cover - passthrough for informative messages
        raise SimulationError(f"Unable to parse STL file: {exc}") from exc

    if isinstance(mesh, trimesh.Scene):
        mesh = mesh.dump(concatenate=True)

    if not isinstance(mesh, trimesh.Trimesh):
        raise SimulationError("Unsupported mesh type in STL file.")

    if mesh.faces.shape[0] == 0:
        raise SimulationError("Mesh contains no faces after parsing.")

    if hasattr(mesh, "remove_duplicate_faces"):
        mesh.remove_duplicate_faces()  # type: ignore[attr-defined]
    if hasattr(mesh, "remove_degenerate_faces"):
        mesh.remove_degenerate_faces()  # type: ignore[attr-defined]
    mesh.remove_infinite_values()
    mesh.remove_unreferenced_vertices()

    return mesh


def apply_rotation(mesh: trimesh.Trimesh, rotation: Rotation) -> None:
    radians = np.radians([rotation.x, rotation.y, rotation.z])
    matrix = trimesh.transformations.euler_matrix(*radians, axes="sxyz")
    mesh.apply_transform(matrix)


def compute_mesh_metrics(mesh: trimesh.Trimesh) -> MeshMetrics:
    bbox = mesh.bounding_box.extents.astype(float)
    length, width, height = bbox.tolist()
    frontal_area = max(width * height, 1e-6)
    surface_area = float(mesh.area if mesh.area else 0.0)
    volume = float(abs(mesh.volume) if mesh.volume is not None else 0.0)
    return MeshMetrics(length=length, width=width, height=height, frontal_area=frontal_area, surface_area=surface_area, volume=volume)


def compute_drag_coefficient(
    metrics: MeshMetrics,
    wind_speed: float,
    air_density: float,
) -> Tuple[float, float, float, float]:
    reference_length = max(metrics.length, 1e-4)
    reynolds = (air_density * wind_speed * reference_length) / \
        AIR_DYNAMIC_VISCOSITY

    slenderness = reference_length / max(metrics.width + metrics.height, 1e-4)
    bluntness_factor = np.clip(
        (metrics.width + metrics.height) / (2 * reference_length), 0.15, 1.4)
    surface_ratio = np.clip(
        metrics.surface_area / (2 * (metrics.length * metrics.width + metrics.length *
                                metrics.height + metrics.width * metrics.height) + 1e-6),
        0.5,
        1.5,
    )

    base_cd = 0.18
    cd = base_cd + 0.55 * bluntness_factor * surface_ratio
    cd *= np.clip(1.0 / np.sqrt(slenderness), 0.6, 1.25)

    if reynolds < 2e5:
        cd *= 1.12
    elif reynolds > 8e5:
        cd *= 0.94

    cd = float(np.clip(cd, 0.15, 1.25))
    drag_force = 0.5 * air_density * wind_speed**2 * cd * metrics.frontal_area
    return cd, drag_force, reference_length, reynolds


def build_summary(cd: float, reynolds: float) -> str:
    regime = "laminar" if reynolds < 2e5 else "transitional" if reynolds < 8e5 else "turbulent"
    if cd < 0.25:
        descriptor = "streamlined"
    elif cd < 0.45:
        descriptor = "moderately streamlined"
    else:
        descriptor = "bluff"
    return f"Cd={cd:.2f} indicates a {descriptor} body operating in the {regime} regime (Re={reynolds:,.0f})."


def run_simulation(
    file_bytes: bytes,
    rotation: Rotation,
    wind_speed: float,
    air_density: float,
) -> SimulationResult:
    if wind_speed <= 0:
        raise SimulationError("Wind speed must be positive.")
    if air_density <= 0:
        raise SimulationError("Air density must be positive.")

    mesh = load_mesh(file_bytes)
    apply_rotation(mesh, rotation)
    metrics = compute_mesh_metrics(mesh)
    cd, drag_force, reference_length, reynolds = compute_drag_coefficient(
        metrics, wind_speed, air_density)

    summary = build_summary(cd, reynolds)

    return SimulationResult(
        drag_coefficient=cd,
        drag_force_newtons=drag_force,
        frontal_area_m2=metrics.frontal_area,
        reference_length_m=reference_length,
        reynolds_number=reynolds,
        mesh_dimensions_m={"length": metrics.length,
                           "width": metrics.width, "height": metrics.height},
        summary=summary,
    )
