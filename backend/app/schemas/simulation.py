from pydantic import BaseModel, Field


class Rotation(BaseModel):
    """Euler rotation angles in degrees."""

    x: float = Field(0.0, description="Rotation around X axis (roll)")
    y: float = Field(0.0, description="Rotation around Y axis (pitch)")
    z: float = Field(0.0, description="Rotation around Z axis (yaw)")


class SimulationResult(BaseModel):
    drag_coefficient: float = Field(...,
                                    description="Dimensionless drag coefficient")
    drag_force_newtons: float = Field(...,
                                      description="Drag force at the supplied wind speed")
    frontal_area_m2: float = Field(...,
                                   description="Projected frontal area facing the wind")
    reference_length_m: float = Field(...,
                                      description="Characteristic length aligned with flow")
    reynolds_number: float = Field(...,
                                   description="Reynolds number for the current setup")
    mesh_dimensions_m: dict[str, float] = Field(
        ..., description="Axis-aligned bounding box lengths for the oriented mesh"
    )
    summary: str = Field(...,
                         description="Human-readable interpretation of the result")


class SimulationResponse(BaseModel):
    result: SimulationResult
    wind_speed: float
    air_density: float


class ErrorResponse(BaseModel):
    detail: str
