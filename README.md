# Pinewood CFD Lab

A full-stack playground that lets you upload pinewood derby STL files, orient them relative to the wind, and estimate drag via a lightweight CFD-inspired heuristic. The backend uses FastAPI, `trimesh`, and `numpy` to process meshes, while the frontend relies on Vite + React + Three.js for upload UX and interactive previews.

## Prerequisites

- Python 3.11+
- Node.js 18+

## Backend Setup

```bash
cd backend
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\Scripts\activate
pip install -e .[dev]
uvicorn app.main:app --reload --port 8000
```

## Frontend Setup

```bash
cd frontend
npm install
npm run dev -- --host
```

The Vite dev server runs on `http://localhost:5173` and proxies requests to the FastAPI instance at `http://localhost:8000`.

## Running Tests

```bash
cd backend
pytest
```

## Environment Variables

Copy `.env.example` to `.env` and adjust if you need to change defaults such as upload size limits or baseline air density. The backend automatically ensures `app_data/uploads` exists.

## API Overview

- `POST /api/simulations/`
  - Multipart form fields: `file` (.stl), `rotation` (JSON string with `x`, `y`, `z` degrees), `wind_speed` (m/s), `air_density` (kg/m³)
  - Response: drag coefficient, drag force, frontal area, Reynolds number, and dimension metadata.

## Notes

- The drag computation uses bounding-box heuristics tuned for pinewood derby scales. Swap out `app/services/cfd.py` with a high-fidelity solver when available; the API contract stays the same.
- The Three.js viewer centers the geometry, scales it to fit the preview pane automatically, and uses the +X axis as the incoming wind direction (also indicated onscreen) so your rotations match the backend orientation.
