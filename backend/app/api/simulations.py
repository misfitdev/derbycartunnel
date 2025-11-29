import json
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, UploadFile

from app.core.config import Settings, settings
from app.schemas.simulation import ErrorResponse, Rotation, SimulationResponse
from app.services.cfd import SimulationError, run_simulation

router = APIRouter(prefix="/simulations", tags=["simulations"])


def get_settings() -> Settings:
    return settings


@router.post("/", response_model=SimulationResponse, responses={400: {"model": ErrorResponse}})
async def create_simulation(
    file: UploadFile = File(...,
                            description="STL mesh of the pinewood derby car"),
    rotation: str = Form("{}", description="JSON payload with Euler angles"),
    wind_speed: float = Form(settings.default_wind_speed,
                             description="Wind speed in m/s"),
    air_density: float = Form(
        settings.default_air_density, description="Air density in kg/m^3"),
    cfg: Settings = Depends(get_settings),
) -> SimulationResponse:
    extension = Path(file.filename or "").suffix.lower()
    if extension not in {".stl"}:
        raise SimulationError("Only .stl files are supported.")

    try:
        payload = json.loads(rotation) if rotation else {}
    except json.JSONDecodeError as exc:
        raise SimulationError("Rotation must be valid JSON.") from exc
    rotation_model = Rotation(**payload)

    contents = await file.read()
    if len(contents) == 0:
        raise SimulationError("Uploaded file is empty.")
    if len(contents) > cfg.max_file_size_bytes:
        raise SimulationError("Uploaded file exceeds size limit.")

    result = run_simulation(contents, rotation_model, wind_speed, air_density)
    return SimulationResponse(result=result, wind_speed=wind_speed, air_density=air_density)
