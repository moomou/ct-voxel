import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import * as THREE from "three";
import { radixSort } from "three/examples/jsm/utils/SortUtils.js";
import { getDirection, objectDirection } from "three/tsl";

type Data = Float32Array;
type Vec3 = [number, number, number];
type Vec2 = [number, number];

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
const faces = [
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

function setupVoxelSpace() {
  const SIZE = 128;
  const WORLD_CENTER: Vec3 = [64, 32, 64];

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
    // most naive way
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
    // big sphere
    addSphere([64, 32, 64], 32, 0.5); // "skin"
    addSphere([64, 40, 64], 8, 0.8); // "organ1"
    addSphere([64, 16, 64], 8, 0.7); // "organ2"
    addCube([64, 16, 80], 10, 1); // bone

    // setup up a plane at the bottom
    for (let z = 0; z < SIZE; z++) {
      for (let x = 0; x < SIZE; x++) {
        const idx = get1DIndex(x, 0, z);
        data[idx] = 1;
        densitys[idx] = 1;
      }
    }
  })();

  const positions = [];
  const colors = [];
  const indices = [];

  let v = 0;
  for (const [x, y, z] of voxelWorld()) {
    const block = getVoxel(x, y, z);

    if (block.data) {
      for (const { dir, corners } of faces) {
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

  // 3. Animation Loop
  function animate() {
    requestAnimationFrame(animate);

    // Required if enableDamping is true
    controls.update();

    renderer.render(scene, camera);
  }
  animate();
}

setupVoxelSpace();

function bootstrapCube() {
  // 2. Add an Object (A Cube)
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshNormalMaterial(); // Easy colors based on normals
  const cube = new THREE.Mesh(geometry, material);

  scene.add(cube);
  camera.position.z = 5;

  // 3. Animation Loop
  function animate() {
    requestAnimationFrame(animate);

    cube.rotation.x += 0.01;
    cube.rotation.y += 0.01;

    renderer.render(scene, camera);
  }

  animate();
}

// bootstrapCube();
