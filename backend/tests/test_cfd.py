import io

import pytest
import trimesh

from app.schemas.simulation import Rotation
from app.services.cfd import SimulationError, run_simulation


def mesh_to_bytes(mesh: trimesh.Trimesh) -> bytes:
    buffer = io.BytesIO()
    mesh.export(buffer, file_type="stl")
    return buffer.getvalue()


def test_run_simulation_returns_plausible_cd() -> None:
    mesh = trimesh.creation.box(extents=(0.18, 0.04, 0.03))
    file_bytes = mesh_to_bytes(mesh)

    result = run_simulation(file_bytes, Rotation(
        x=0, y=0, z=0), wind_speed=10.0, air_density=1.225)

    assert 0.15 <= result.drag_coefficient <= 0.8
    assert result.frontal_area_m2 == pytest.approx(0.04 * 0.03, rel=1e-3)
    assert result.drag_force_newtons > 0
    assert "Cd" in result.summary


def test_run_simulation_rejects_non_positive_wind() -> None:
    mesh = trimesh.creation.box(extents=(0.18, 0.04, 0.03))
    file_bytes = mesh_to_bytes(mesh)

    with pytest.raises(SimulationError):
        run_simulation(file_bytes, Rotation(),
                       wind_speed=0.0, air_density=1.225)


def test_rotation_changes_dimensions() -> None:
    mesh = trimesh.creation.box(extents=(0.18, 0.04, 0.03))
    file_bytes = mesh_to_bytes(mesh)

    result_yaw = run_simulation(file_bytes, Rotation(
        z=90), wind_speed=10.0, air_density=1.225)
    result_no_rotation = run_simulation(
        file_bytes, Rotation(), wind_speed=10.0, air_density=1.225)

    assert result_yaw.mesh_dimensions_m["length"] == pytest.approx(
        result_no_rotation.mesh_dimensions_m["width"], rel=1e-2)
