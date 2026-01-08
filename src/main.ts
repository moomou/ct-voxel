import * as THREE from "three";
import FFT from "fft.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

type Vec3 = [number, number, number];
type Vec2 = [number, number];

const I0 = 1000; // Initial photon count (Intensity)

// 1. Create a 128x128 buffer for the X-ray image
const detectorWidth = 128;
const detectorHeight = 128;
const xrayData = new Float32Array(detectorWidth * detectorHeight);

/**
 * Iterates through a 3D grid and yields [x, y, z] coordinates.
 */
function* voxelStepper(
  xRange: Vec2,
  yRange: Vec2,
  zRange: Vec2
): Generator<Vec3> {
  const [zStart, zEnd] = zRange;
  const [yStart, yEnd] = yRange;
  const [xStart, xEnd] = xRange;

  for (let z = zStart; z < zEnd; z++) {
    for (let y = yStart; y < yEnd; y++) {
      for (let x = xStart; x < xEnd; x++) {
        yield [x, y, z];
      }
    }
  }
}

function* voxelStepperAll(size: number): Generator<Vec3> {
  for (const coord of voxelStepper([0, size], [0, size], [0, size])) {
    yield coord;
  }
}

// 1. Scene Setup
const scene = new THREE.Scene();
const axesHelper = new THREE.AxesHelper(25);

scene.add(axesHelper);
const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.1,
  1000
);
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

renderer.render(scene, camera);

// Handle Window Resize
window.addEventListener("resize", () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();

  renderer.setSize(window.innerWidth, window.innerHeight);
});

const controls = new OrbitControls(camera, renderer.domElement);

// must be counter clock wise so when cameras is OUTSIDE we can see the
// face
const FACES = [
  {
    // Left (-X)
    dir: [-1, 0, 0],
    corners: [
      [0, 0, 0],
      [0, 0, 1],
      [0, 1, 1],
      [0, 1, 0],
    ],
  },
  {
    // Right (+X)
    dir: [1, 0, 0],
    corners: [
      [1, 0, 1],
      [1, 0, 0],
      [1, 1, 0],
      [1, 1, 1],
    ],
  },
  {
    // Top (+Y)
    dir: [0, 1, 0],
    corners: [
      [0, 1, 1],
      [1, 1, 1],
      [1, 1, 0],
      [0, 1, 0],
    ],
  },
  {
    // Bottom (-Y)
    dir: [0, -1, 0],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 0, 1],
      [0, 0, 1],
    ],
  },
  {
    // Front (+Z)
    dir: [0, 0, 1],
    corners: [
      [1, 0, 1],
      [0, 0, 1],
      [0, 1, 1],
      [1, 1, 1],
    ],
  },
  {
    // Back (-Z)
    dir: [0, 0, -1],
    corners: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
  },
];

function setupVoxelWorld() {
  const SIZE = 128;
  const HALF_SIZE = 64;
  const WORLD_CENTER: Vec3 = [64, 32, 64];

  const fft = new FFT(SIZE);

  const voxelWorld = () => voxelStepperAll(SIZE);
  const getObjectId = (() => {
    let objid = 1;
    return () => objid++;
  })();
  function get1DIndex(x: number, y: number, z: number) {
    return x + y * SIZE + z * (SIZE * SIZE);
  }
  function getVoxel(x: number, y: number, z: number) {
    const idx = get1DIndex(x, y, z);
    return {
      data: data[idx],
      density: densitys[idx],
    };
  }

  // stores object id
  const data = new Uint8Array(SIZE * SIZE * SIZE);
  // stores density
  const densitys = new Float32Array(SIZE * SIZE * SIZE);

  function addSphere(center: Vec3, radius: number, density: number) {
    const objid = getObjectId();
    const [i, j, k] = center;

    for (const [x, y, z] of voxelStepper(
      [i - radius, i + radius],
      [j - radius, j + radius],
      [k - radius, k + radius]
    )) {
      // check if current point is inside or outside of the sphere
      // dist(x, center) < sqrt(r)
      const dx = x - i;
      const dy = y - j;
      const dz = z - k;
      if (dx * dx + dy * dy + dz * dz <= radius * radius) {
        // inside
        const idx = get1DIndex(x, y, z);
        data[idx] = objid;
        densitys[idx] = density;
      }
    }
    return objid;
  }

  function addCube(center: Vec3, width: number, density: number) {
    const objid = getObjectId();
    const [i, j, k] = center;
    const halfWidth = width / 2;

    for (const [x, y, z] of voxelStepper(
      [i - halfWidth, i + halfWidth],
      [j - halfWidth, j + halfWidth],
      [k - halfWidth, k + halfWidth]
    )) {
      // inside cube when within the 6 walls
      const dx = x - i;
      const dy = y - j;
      const dz = z - k;

      const checks = [
        dx > -halfWidth, // > left
        dx < halfWidth, // < right
        dy > -halfWidth,
        dy < halfWidth,
        dz < halfWidth,
        dz > -halfWidth,
      ];

      if (checks.every(Boolean)) {
        // if all true, within the bounds of cube
        const idx = get1DIndex(x, y, z);
        data[idx] = objid;
        densitys[idx] = density;
      }
    }
    return objid;
  }

  (function setupScene() {
    // 1. The "Skull" (Hollow Sphere)
    // We add a large sphere, then an "air" sphere inside it
    addSphere([64, 64, 64], 60, 1.0);
    addSphere([64, 64, 64], 56, 0.0); // Hollow out the inside

    // 2. Internal "Organs" with different densities
    addSphere([45, 64, 64], 15, 0.3); // Left lobe
    addSphere([83, 64, 64], 15, 0.3); // Right lobe

    // 3. A "Spine" (Central Cube)
    addCube([64, 64, 64], 12, 1.2);

    // 4. A Small "Foreign Object" (High contrast test)
    addSphere([64, 90, 40], 5, 1.5);

    // 5. STREAK ARTIFACT TEST (Metal Insert)
    // A very high density object. In real CT, these cause "streak artifacts."
    addCube([100, 80, 64], 6, 5.0);

    // 6. The "Scanning Table" (Bottom Plane)
    for (let z = 0; z < SIZE; z++) {
      for (let x = 0; x < SIZE; x++) {
        const idx = get1DIndex(x, 5, z);
        data[idx] = 1;
        densitys[idx] = 0.8;
      }
    }
  })();

  function take2DXray(angle: number) {
    // angle to radian
    const rad = (Math.PI * angle) / 180;
    const detector = new Float32Array(SIZE * SIZE);

    for (let v = 0; v < SIZE; v++) {
      // v for y
      for (let u = 0; u < SIZE; u++) {
        // u for x
        let density = 0;
        for (let d = -64; d < 64; d++) {
          // d for z; note the range here is -64 to 64 because we want the X ray to rotate around the center of the voxel world but our coordinate system is from 0 to 128
          const x = Math.floor(
            HALF_SIZE + (u - HALF_SIZE) * Math.cos(rad) - d * Math.sin(rad)
          );
          const z = Math.floor(
            HALF_SIZE + (u - HALF_SIZE) * Math.sin(rad) + d * Math.cos(rad)
          );
          const y = v;

          if (x >= 0 && x < SIZE && y >= 0 && y < SIZE && z >= 0 && z < SIZE) {
            const voxel = getVoxel(x, y, z);
            density += voxel.density;
          }
        }

        const I = I0 * Math.exp(-density * 0.05); // 0.05 is the "attenuation coefficient"
        detector[u + v * SIZE] = I;
      }
    }

    return detector;
  }

  const xray2DByDeg: Array<Float32Array> = [];
  for (let deg = 0; deg < 180; deg++) {
    xray2DByDeg.push(take2DXray(deg));
  }

  function getSinogramData(yValue: number) {
    const sinogram = new Float32Array(180 * SIZE);

    for (let deg = 0; deg < 180; deg++) {
      const xray2d = xray2DByDeg[deg];

      // now grab the density at Y
      for (let u = 0; u < SIZE; u++) {
        const observed = xray2d[u + yValue * SIZE];
        const calculated = -Math.log(Math.max(observed, 0.001) / I0);

        sinogram[u + deg * SIZE] = calculated;
      }
    }

    return sinogram;
  }

  const ramp = new Float32Array(SIZE);
  // fft is stored [DC, pos_low, ... pos_max, neg_max, ... neg_low]
  for (let i = 0; i < SIZE; i++) {
    let freq = 0;
    if (i <= SIZE / 2) {
      freq = i; // DC @ 0, pos freq ramps up
    } else {
      freq = SIZE - i; // neg also ramps up
    }
    ramp[i] = freq / HALF_SIZE;
  }

  function applyFFTRampFilter(sinogramRow: Float32Array) {
    const complexRow = fft.createComplexArray();
    const filteredRow = new Float32Array(SIZE);

    fft.toComplexArray(sinogramRow, complexRow);

    const spectrum = fft.createComplexArray();
    fft.transform(spectrum, complexRow);

    // apply the filter
    for (let i = 0; i < SIZE; i++) {
      spectrum[2 * i] *= ramp[i]; // real
      spectrum[2 * i + 1] *= ramp[i]; // imaginary
    }

    // inverse fft
    const resultComplex = fft.createComplexArray();
    fft.inverseTransform(resultComplex, spectrum);

    // back to real value
    fft.fromComplexArray(resultComplex, filteredRow);
    return filteredRow;
  }

  function backProjectWithRampFilter(y: number) {
    const reconSlice = new Float32Array(SIZE * SIZE);

    const sinogram = getSinogramData(y);
    const filteredSinogram = new Float32Array(sinogram.length);

    // apply ramp filter
    // which is a V shaped filter - ie high freq gets thru
    for (let deg = 0; deg < 180; deg++) {
      const start = deg * SIZE;
      const row = sinogram.slice(start, start + SIZE);
      filteredSinogram.set(applyFFTRampFilter(row), start);
    }

    for (let deg = 0; deg < 180; deg++) {
      const rad = (Math.PI * deg) / 180;
      for (let z = 0; z < SIZE; z++) {
        for (let x = 0; x < SIZE; x++) {
          const xC = x - HALF_SIZE;
          const zC = z - HALF_SIZE;

          // inverse radon transform
          const u = Math.floor(
            HALF_SIZE + xC * Math.cos(rad) + zC * Math.sin(rad)
          );

          if (u >= 0 && u < SIZE) {
            reconSlice[x + z * SIZE] += filteredSinogram[u + deg * SIZE];
          }
        }
      }
    }
    return reconSlice;
  }

  const full3DRecon = new Float32Array(SIZE * SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    const xzSlice = backProjectWithRampFilter(y);
    for (let i = 0; i < SIZE * SIZE; i++) {
      full3DRecon[y * (SIZE * SIZE) + i] = xzSlice[i];
    }
  }

  function yzFrom3DRecon(xValue: number) {
    const yzSlice = new Float32Array(SIZE * SIZE);
    for (let z = 0; z < SIZE; z++) {
      for (let y = 0; y < SIZE; y++) {
        const volIdx = xValue + y * SIZE * SIZE + z * SIZE;
        yzSlice[y + z * SIZE] = full3DRecon[volIdx];
      }
    }
    return yzSlice;
  }

  const positions = [];
  const colors = [];
  const indices = [];

  let v = 0;
  for (const [x, y, z] of voxelWorld()) {
    const block = getVoxel(x, y, z);

    if (block.data) {
      for (const { dir, corners } of FACES) {
        const nn = getVoxel(x + dir[0], y + dir[1], z + dir[2]);

        if (!nn.data) {
          for (const corner of corners) {
            positions.push(x + corner[0], y + corner[1], z + corner[2]);
          }

          if (block.density > 0.01) {
            indices.push(
              v + 0,
              v + 1,
              v + 2, // tri1
              v + 2,
              v + 3,
              v + 0 // tri2
            );

            // 2. Add the SAME density color 4 times (once for each corner)
            for (let i = 0; i < 4; i++) {
              // Using density for R, G, and B creates a grayscale (0=black, 1=white)
              colors.push(block.density, block.density, block.density);
            }

            v += 4;
          }
        }
      }
    }
  }

  const posArray = new Float32Array(positions);
  const idxArray = new Uint32Array(indices);

  // Create the Geometry
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(posArray, 3));
  geometry.setIndex(new THREE.BufferAttribute(idxArray, 1));
  // geometry.setAttribute("color", new THREE.BufferAttribute(colorArray, 3));

  geometry.computeVertexNormals();

  const material = new THREE.MeshLambertMaterial({
    // vertexColors: true, // THIS IS THE KEY LINE
    // color: 0x228b22, // Forest Green
    // flatShading: true, // Makes the cube edges look crisp
    transparent: true,
    opacity: 0.6,
    side: THREE.DoubleSide,
    // depthWrite: false, // Prevents weird "cutout" artifacts through overlapping voxels
  });
  const mesh = new THREE.Mesh(geometry, material);

  camera.position.set(200, 200, 200);
  camera.lookAt(...WORLD_CENTER); // Look at the center of your voxel volume

  // Add a bright light from above (like the sun)
  const sunLight = new THREE.DirectionalLight(0xffffff, 1.0);
  sunLight.position.set(50, 100, 50);
  scene.add(sunLight);

  scene.add(mesh);
  renderer.render(scene, camera);

  // Set the point the camera should rotate around (the center of your 128^3 world)
  controls.target.set(64, 32, 64);

  // Enable "Damping" (Weight/Friction)
  // This makes the movement feel smooth and organic instead of robotic
  controls.enableDamping = true;
  controls.dampingFactor = 0.05;

  // Optional: Limit how far the user can zoom
  controls.minDistance = 10;
  controls.maxDistance = 500;

  function drawSinogram(y: number) {
    const sinCanvas = document.getElementById(
      "sinogramCanvas"
    ) as HTMLCanvasElement;

    const ctx = sinCanvas.getContext("2d")!;

    const data = getSinogramData(y);
    const imageData = ctx.createImageData(SIZE, 180);

    // Find max density in this sinogram to normalize brightness
    const maxDensity = Math.max(...data) || 1;

    for (let i = 0; i < data.length; i++) {
      // Normalize 0.0 -> 1.0 then scale to 255
      const brightness = (data[i] / maxDensity) * 255;

      const idx = i * 4;
      imageData.data[idx] = brightness; // Red
      imageData.data[idx + 1] = brightness; // Green
      imageData.data[idx + 2] = brightness; // Blue
      imageData.data[idx + 3] = 255; // Alpha (fully opaque)
    }

    ctx.putImageData(imageData, 0, 0);
  }

  function drawReconstructionYZ(x: number) {
    const ctCanvas = document.getElementById("ctYZCanvas") as HTMLCanvasElement;
    const ctCtx = ctCanvas.getContext("2d")!;

    const data = yzFrom3DRecon(x);
    const imageData = ctCtx.createImageData(SIZE, SIZE);

    // Normalization is key because values will be very high
    const maxVal = Math.max(...data) || 1;

    for (let i = 0; i < data.length; i++) {
      const brightness = (data[i] / maxVal) * 255;
      const idx = i * 4;
      imageData.data[idx] = brightness;
      imageData.data[idx + 1] = brightness;
      imageData.data[idx + 2] = brightness;
      imageData.data[idx + 3] = 255;
    }
    ctCtx.putImageData(imageData, 0, 0);
  }

  function drawReconstructionXZ(y: number) {
    const ctCanvas = document.getElementById("ctXZCanvas") as HTMLCanvasElement;
    const ctCtx = ctCanvas.getContext("2d")!;

    const data = backProjectWithRampFilter(y);
    const imageData = ctCtx.createImageData(SIZE, SIZE);

    // Normalization is key because values will be very high
    const maxVal = Math.max(...data) || 1;

    for (let i = 0; i < data.length; i++) {
      const brightness = (data[i] / maxVal) * 255;
      const idx = i * 4;
      imageData.data[idx] = brightness;
      imageData.data[idx + 1] = brightness;
      imageData.data[idx + 2] = brightness;
      imageData.data[idx + 3] = 255;
    }
    ctCtx.putImageData(imageData, 0, 0);
  }

  const slider = document.getElementById("ySlider")!;
  slider.addEventListener("input", (e: any) => {
    const y = parseInt(e.target.value);
    const yLabel = document.getElementById("yLabel")!;
    yLabel.innerText = y.toString();

    drawSinogram(y);
    drawReconstructionXZ(y);
    drawReconstructionYZ(y);
  });

  setTimeout(() => {
    drawSinogram(0);
    drawReconstructionXZ(0);
  }, 3);

  // 3. Animation Loop
  function animate() {
    requestAnimationFrame(animate);

    // Required if enableDamping is true
    controls.update();

    renderer.render(scene, camera);
  }

  animate();
}

setupVoxelWorld();
