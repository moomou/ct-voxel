# CT Voxel Reconstruction

A 3D CT scan reconstruction simulator built with Three.js. This project implements the complete computed tomography pipeline including X-ray projection, sinogram generation, and filtered back-projection reconstruction using FFT-based ramp filtering.

![Screenshot](screenshot.png)

## Features

- **3D Voxel World**: Interactive 128×128×128 voxel volume with procedurally generated anatomical structures
- **X-Ray Simulation**: Simulates X-ray projections from 180 different angles around the object
- **Sinogram Visualization**: Real-time sinogram display showing projection data at each slice
- **CT Reconstruction**: Filtered back-projection algorithm with FFT-based ramp filter
- **Interactive Visualization**:
  - 3D voxel rendering with Three.js and OrbitControls
  - Slice viewer with adjustable Y-axis slider
  - Real-time reconstruction preview (XZ and YZ slices)
- **Anatomical Phantom**: Includes skull, internal organs, spine, foreign objects, and metal artifact simulation

## Technical Details

### Reconstruction Algorithm

The project implements the filtered back-projection algorithm:

1. **Forward Projection**: Simulates X-ray attenuation through the voxel volume
   - Beer-Lambert law: `I = I₀ × e^(-μ×x)`
   - 180 projections over 180°

2. **Sinogram Generation**: Collects projection data for each slice angle

3. **Ramp Filtering**: Applies frequency-domain filtering using FFT
   - Converts to frequency domain with FFT
   - Applies ramp filter (high-pass)
   - Inverse FFT back to spatial domain

4. **Back-Projection**: Smears filtered projections back across the reconstruction grid

### Dependencies

- **Three.js**: 3D rendering engine
- **fft.js**: Fast Fourier Transform for ramp filtering
- **Vite**: Build tool and dev server
- **TypeScript**: Type safety

## Getting Started

### Installation

```bash
bun install
```

### Development

```bash
bun run dev
```

Then open `http://localhost:5173` in your browser.

### Build

```bash
bun run build
```

## Controls

- **Mouse Drag**: Rotate the 3D view
- **Scroll**: Zoom in/out
- **Y Slider**: Adjust the slice height to view different sinogram and reconstruction slices

## Visualization Panels

1. **Sinogram**: Shows the raw projection data (angle vs detector position)
2. **CT XZ Slice**: Cross-sectional reconstruction at selected Y height
3. **CT YZ Slice**: Coronal slice reconstruction
4. **3D View**: Interactive voxel volume with orbit controls

## Implementation Notes

- Voxel faces are only rendered when adjacent to empty space (greedy meshing optimization)
- Material uses transparency (60% opacity) to see internal structures
- Metal artifact simulation included (high density cube creates streak artifacts)
- Density-based grayscale coloring for realistic CT appearance

## Project Structure

```
src/
├── main.ts          # Main application logic
└── @types/
    └── fft.js.d.ts  # TypeScript definitions for fft.js
```