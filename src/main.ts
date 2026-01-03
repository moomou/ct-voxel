import * as THREE from "three";
import FFT from "fft.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";

type Vec3 = [number, number, number];
type Vec2 = [number, number];

// 1. Create a 128x128 buffer for the X-ray image
const detectorWidth = 128;
const detectorHeight = 128;
const xrayData = new Float32Array(detectorWidth * detectorHeight);

// 2. Create the Three.js Texture
const xrayTexture = new THREE.DataTexture(
  xrayData,
  detectorWidth,
  detectorHeight,
  THREE.RedFormat, // We only need one channel (density)
  THREE.FloatType
);

// 3. Create a Plane to display the X-ray
const planeGeo = new THREE.PlaneGeometry(50, 50);
const planeMat = new THREE.MeshBasicMaterial({ map: xrayTexture });

const detectorPlane = new THREE.Mesh(planeGeo, planeMat);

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

scene.add(detectorPlane);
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
  const out = fft.createComplexArray();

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

  // (function setupScene() {
  //   // add objects; note we need to add from largest to smallest
  //   // due to how data and density are written
  //   addSphere([64, 32, 64], 32, 0.5); // "skin"
  //   addSphere([64, 40, 64], 8, 0.8); // "organ1"
  //   addSphere([64, 16, 64], 8, 0.7); // "organ2"
  //   addCube([64, 16, 80], 10, 1); // bone

  //   // setup up a plane at the bottom
  //   for (let z = 0; z < SIZE; z++) {
  //     for (let x = 0; x < SIZE; x++) {
  //       const idx = get1DIndex(x, 0, z);
  //       data[idx] = 1;
  //       densitys[idx] = 1;
  //     }
  //   }
  // })();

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

    // 5. The "Scanning Table" (Bottom Plane)
    for (let z = 0; z < SIZE; z++) {
      for (let x = 0; x < SIZE; x++) {
        const idx = get1DIndex(x, 5, z);
        data[idx] = 1;
        densitys[idx] = 0.8;
      }
    }
  })();

  // (function setupScene() {
  //   const SIZE = 128;
  //   // 1. THE SKULL (High Density Shell)
  //   // Outer bone layer
  //   addSphere([64, 64, 64], 60, 1.0);
  //   // Air/Brain cavity (hollows the skull)
  //   addSphere([64, 64, 64], 56, 0.01);

  //   // 2. THE BRAIN (Low Density Mass)
  //   // Fills the cavity with a soft tissue density
  //   addSphere([64, 64, 64], 54, 0.2);

  //   // 3. VENTRICLES (Empty Space)
  //   // Two symmetrical "butterfly" shapes in the center
  //   addSphere([54, 64, 64], 8, 0.0);
  //   addSphere([74, 64, 64], 8, 0.0);

  //   // 4. THE "SPINE" & CANAL
  //   // A dense cube with a hollow center to test edge-preserving filtering
  //   addCube([64, 64, 64], 16, 1.2);
  //   addSphere([64, 64, 64], 4, 0.0); // Hollow center of the spine

  //   // 5. RESOLUTION TEST (Small "Seeds")
  //   // A row of tiny, high-density points.
  //   // If your Ramp filter is working, you'll see separate dots.
  //   // If not, they will blur into one gray line.
  //   for (let i = 0; i < 5; i++) {
  //     addSphere([40 + i * 12, 40, 90], 2, 1.8);
  //   }

  //   // 6. STREAK ARTIFACT TEST (Metal Insert)
  //   // A very high density object. In real CT, these cause "streak artifacts."
  //   addCube([100, 80, 64], 6, 5.0);

  //   // 7. THE SCANNING BED
  //   // A flat horizontal plane at the bottom
  //   for (let z = 0; z < SIZE; z++) {
  //     for (let x = 0; x < SIZE; x++) {
  //       // Create a table 4 units thick
  //       for (let y = 2; y < 6; y++) {
  //         const idx = get1DIndex(x, y, z);
  //         data[idx] = 1;
  //         densitys[idx] = 0.6;
  //       }
  //     }
  //   }
  // })();

  function take2DXray(angle: number) {
    // angle to radian
    const rad = (Math.PI * angle) / 180;
    const detector = new Float32Array(SIZE * SIZE);

    for (let v = 0; v < SIZE; v++) {
      for (let u = 0; u < SIZE; u++) {
        // rotate along the center of the object
        let density = 0;
        for (let d = -64; d < 64; d++) {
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

        detector[u + v * SIZE] = density;
      }
    }

    return detector;
  }

  const xray2DByDeg: Array<Float32Array> = [];
  for (let deg = 0; deg < 180; deg++) {
    xray2DByDeg.push(take2DXray(deg));
  }

  function getSinogramData(yValue: number) {
    // sinogram y axis = deg
    // sinogram x axis = x
    const sinogram = new Float32Array(180 * SIZE);

    for (let deg = 0; deg < 180; deg++) {
      const xray2d = xray2DByDeg[deg];
      // now grab the density at Y
      for (let u = 0; u < SIZE; u++) {
        sinogram[u + deg * SIZE] = xray2d[u + yValue * SIZE];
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
  const colorArray = new Float32Array(colors);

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

  // camera.position.set(128, 128, 128);
  // camera.lookAt(64, 64, 64);
  camera.position.set(200, 200, 200);
  camera.lookAt(...WORLD_CENTER); // Look at the center of your voxel volume

  // Add a bright light from above (like the sun)
  const sunLight = new THREE.DirectionalLight(0xffffff, 1.0);
  sunLight.position.set(50, 100, 50);
  scene.add(sunLight);

  // Add a soft ambient light so the shadows aren't pure black
  // const ambientLight = new THREE.AmbientLight(0x404040);
  // scene.add(ambientLight);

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

  let currentAngle = 0;

  function updateXray() {
    currentAngle += 1; // Orbit 1 degree per frame
    const rad = (currentAngle * Math.PI) / 180;

    for (let v = 0; v < 128; v++) {
      for (let u = 0; u < 128; u++) {
        let totalDensity = 0;

        // Raymarching
        for (let d = -64; d < 64; d++) {
          // The formula we discussed:
          const x = Math.floor(
            64 + (u - 64) * Math.cos(rad) + d * Math.sin(rad)
          );
          const z = Math.floor(
            64 - (u - 64) * Math.sin(rad) + d * Math.cos(rad)
          );
          const y = v;

          if (x >= 0 && x < 128 && z >= 0 && z < 128 && y >= 0 && y < 128) {
            totalDensity += densitys[x + y * 128 + z * 128 * 128];
          }
        }

        // Map density to a pixel value (Beer-Lambert Law)
        xrayData[u + v * 128] = Math.exp(-totalDensity * 0.1);
      }
    }

    // Tell Three.js to upload the new data to the GPU
    xrayTexture.needsUpdate = true;

    // Position the detector plane so it orbits with the ray
    detectorPlane.position.set(100 * Math.sin(rad), 64, 100 * Math.cos(rad));
    detectorPlane.lookAt(64, 64, 64);
  }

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

  function drawReconstruction(y: number) {
    const ctCanvas = document.getElementById("ctCanvas") as HTMLCanvasElement;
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
    drawReconstruction(y);
  });

  setTimeout(() => {
    drawSinogram(0);
    drawReconstruction(0);
  }, 3);

  // 3. Animation Loop
  function animate() {
    requestAnimationFrame(animate);

    // Update whenever the slider moves
    // updateXray();

    // Required if enableDamping is true
    controls.update();

    renderer.render(scene, camera);
  }

  animate();
}

setupVoxelWorld();
