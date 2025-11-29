# Pinewood CFD Lab Architecture

## Overview

The application is a two-tier system that lets racers upload a pinewood derby car model in STL format, orient it relative to the incoming airflow, and estimate aerodynamic drag via a lightweight CFD-inspired heuristic. The stack pairs a Python FastAPI service for geometry processing and simulation orchestration with a Vite-powered React + TypeScript client that handles uploads, interactive 3D inspection, and results visualization.

## Backend (FastAPI)

- **File handling**: Accepts multipart uploads (`.stl`) plus rotation angles and wind properties, validates payloads, and streams mesh bytes directly into memory to avoid disk I/O where possible.
- **Geometry + simulation service**: Uses `trimesh` and `numpy` to transform the mesh according to client-provided Euler angles, compute bounding-box-derived metrics, approximate frontal area, and derive a drag coefficient using calibrated heuristics based on slenderness, surface area, and Reynolds number regimes.
- **Results schema**: Responds with drag coefficient, drag force at the requested wind speed, and metadata (dimensions, projected area, Reynolds number) so users can interpret outcomes.
- **Configuration**: Centralized `Settings` object (Pydantic `BaseSettings`) for tunables such as default air density, upload directories, and maximum file size.
- **Testing**: Pytest suite validates the CFD heuristic against procedural meshes (boxes/cylinders) to ensure deterministic outputs for regression safety.

## Frontend (React + Three.js)

- **Upload + controls**: Guided form for STL upload, axis-specific rotation sliders, and wind parameter inputs. Emits `FormData` payload to the backend and renders status toasts for progress/errors.
- **3D viewer**: `@react-three/fiber` + `three` `STLLoader` visualizes the mesh, lets the user orbit and snap-to-wind orientation, and mirrors the numerical rotation values sent to the backend.
- **Results display**: Shows drag coefficient, drag force, frontal area, Reynolds number, and derived metrics with contextual cues (e.g., “streamlined” vs “blunt”).
- **API layer**: Small fetch wrapper centralizes base URL handling and response parsing.

## Data Flow

1. User selects STL, adjusts orientation, and sets wind parameters.
2. Frontend serializes rotation (degrees) and fluid properties to JSON, uploads alongside the STL via `POST /api/simulations`.
3. Backend validates payload, transforms mesh, and computes aerodynamic metrics.
4. Result JSON returns to the client for display, while optional artifacts are cached in an `app_data/uploads` directory for traceability.

## CFD Heuristic

Full CFD solvers (OpenFOAM, SU2) are outside scope for an in-editor prototype, so we approximate drag via:

- Bounding-box frontal area aligned with the wind-facing plane.
- Slenderness ratio-based coefficient blending between streamlined and blunt templates.
- Reynolds number estimation to flag laminar/turbulent expectations and slightly adjust Cd.

The design makes it straightforward to swap in a high-fidelity solver later by replacing the `cfd.py` service while keeping API contracts intact.
