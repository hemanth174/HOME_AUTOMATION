import * as THREE from 'three';

const mat = (color, metalness, roughness) => new THREE.MeshStandardMaterial({ color, metalness, roughness });

function addBox(parent, size, position, material, name) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.name = name || 'component';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCylinder(parent, radius, height, position, material, segments) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, segments || 16), material);
  mesh.position.set(position[0], position[1], position[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function labelTexture(title, subtitle, background, foreground) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  context.fillStyle = background;
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = foreground;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.font = '700 48px Arial, sans-serif';
  context.fillText(title, 256, 105, 460);
  context.font = '500 24px Arial, sans-serif';
  context.fillText(subtitle, 256, 174, 460);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function addLabel(parent, title, subtitle, size, position, background, foreground) {
  const texture = labelTexture(title, subtitle, background, foreground);
  const material = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.72, metalness: 0.05 });
  const label = new THREE.Mesh(new THREE.PlaneGeometry(size[0], size[1]), material);
  label.rotation.x = -Math.PI / 2;
  label.position.set(position[0], position[1], position[2]);
  label.receiveShadow = true;
  parent.add(label);
  return label;
}

function makePinRows(parent, boardWidth, boardLength, boardTop, count, materialSet) {
  const x = boardWidth / 2 - 0.22;
  const span = boardLength - 0.9;
  const firstZ = -span / 2;
  for (const side of [-1, 1]) {
    const rowX = side * x;
    addBox(parent, [0.18, 0.14, span + 0.16], [rowX, boardTop + 0.08, 0], materialSet.header, 'header rail');
    for (let index = 0; index < count; index += 1) {
      const z = firstZ + (span * index) / (count - 1);
      addBox(parent, [0.055, 0.27, 0.055], [rowX, boardTop + 0.15, z], materialSet.gold, 'through-hole pin');
    }
  }
}

function makeRadioModule(parent, kind, colors, boardTop, atZ) {
  const isEsp32 = kind === 'ESP32';
  const moduleWidth = isEsp32 ? 1.52 : 1.62;
  const moduleLength = isEsp32 ? 2.05 : 1.92;
  const moduleHeight = 0.18;
  addBox(parent, [moduleWidth, moduleHeight, moduleLength], [0, boardTop + moduleHeight / 2, atZ], colors.shield, kind + ' radio shield');
  addLabel(parent, kind, isEsp32 ? 'WI-FI  /  BLUETOOTH' : 'ESP-12E  /  WI-FI', [moduleWidth * 0.83, moduleLength * 0.64], [0, boardTop + moduleHeight + 0.008, atZ], '#c4cbd2', '#263341');

  const antennaZ = atZ - moduleLength / 2 - 0.12;
  addBox(parent, [moduleWidth * 0.7, 0.025, 0.48], [0, boardTop + 0.018, antennaZ], colors.antennaBase, 'antenna substrate');
  const traceZ = antennaZ;
  for (let index = -2; index <= 2; index += 1) {
    addBox(parent, [0.038, 0.018, 0.34], [index * 0.115, boardTop + 0.034, traceZ], colors.gold, 'antenna trace');
  }
  addBox(parent, [0.46, 0.018, 0.035], [0, boardTop + 0.034, traceZ - 0.16], colors.gold, 'antenna feed');
}

function createEsp32() {
  const group = new THREE.Group();
  group.name = 'ESP32 30-pin CP2102 development board';
  const width = 2.72;
  const length = 5.6;
  const thickness = 0.12;
  const top = thickness / 2;
  const colors = {
    board: mat(0x16684e, 0.18, 0.56),
    solder: mat(0x899a9c, 0.68, 0.33),
    gold: mat(0xd6a34b, 0.82, 0.24),
    header: mat(0x17212b, 0.1, 0.48),
    shield: mat(0xc4cbd2, 0.72, 0.29),
    antennaBase: mat(0xc48a42, 0.3, 0.4),
    black: mat(0x111821, 0.12, 0.32),
    regulator: mat(0x202a32, 0.12, 0.38),
    usb: mat(0xb8c2cc, 0.84, 0.24),
    port: mat(0x17212b, 0.18, 0.4),
    white: mat(0xe6eadc, 0.12, 0.55)
  };
  addBox(group, [width, thickness, length], [0, 0, 0], colors.board, 'ESP32 PCB');
  makePinRows(group, width, length, top, 15, colors);
  makeRadioModule(group, 'ESP32', colors, top, -0.55);

  addBox(group, [0.62, 0.26, 0.48], [0, top + 0.14, 2.1], colors.usb, 'micro USB connector');
  addBox(group, [0.42, 0.11, 0.018], [0, top + 0.15, 2.35], colors.port, 'USB opening');
  addBox(group, [0.48, 0.12, 0.54], [-0.35, top + 0.08, 1.15], colors.black, 'CP2102 USB serial chip');
  addBox(group, [0.42, 0.1, 0.32], [0.52, top + 0.07, 1.15], colors.regulator, '3.3V regulator');
  addBox(group, [0.32, 0.08, 0.34], [0.36, top + 0.06, 0.54], colors.black, 'flash memory');
  addBox(group, [0.34, 0.08, 0.26], [-0.52, top + 0.06, 1.75], colors.white, 'reset button');
  addBox(group, [0.34, 0.08, 0.26], [0.48, top + 0.06, 1.75], colors.white, 'boot button');
  addLabel(group, 'ESP32 DEVKIT', '30 PIN  /  CP2102', [1.72, 0.52], [0, top + 0.22, 0.72], '#dce7df', '#1e3b31');
  return group;
}

function createEsp8266() {
  const group = new THREE.Group();
  group.name = 'ESP8266 CH340 NodeMCU board';
  const width = 2.72;
  const length = 5.35;
  const thickness = 0.12;
  const top = thickness / 2;
  const colors = {
    board: mat(0x164e50, 0.18, 0.58),
    solder: mat(0x899a9c, 0.68, 0.33),
    gold: mat(0xd6a34b, 0.82, 0.24),
    header: mat(0x17212b, 0.1, 0.48),
    shield: mat(0xc4cbd2, 0.72, 0.29),
    antennaBase: mat(0xc48a42, 0.3, 0.4),
    black: mat(0x111821, 0.12, 0.32),
    regulator: mat(0x202a32, 0.12, 0.38),
    usb: mat(0xb8c2cc, 0.84, 0.24),
    port: mat(0x17212b, 0.18, 0.4),
    white: mat(0xe6eadc, 0.12, 0.55)
  };
  addBox(group, [width, thickness, length], [0, 0, 0], colors.board, 'NodeMCU PCB');
  makePinRows(group, width, length, top, 15, colors);
  makeRadioModule(group, 'ESP8266', colors, top, -0.55);

  addBox(group, [0.62, 0.26, 0.48], [0, top + 0.14, 2.0], colors.usb, 'micro USB connector');
  addBox(group, [0.42, 0.11, 0.018], [0, top + 0.15, 2.25], colors.port, 'USB opening');
  addBox(group, [0.48, 0.12, 0.54], [-0.42, top + 0.08, 1.12], colors.black, 'CH340 USB serial chip');
  addBox(group, [0.42, 0.1, 0.34], [0.5, top + 0.07, 1.12], colors.regulator, '3.3V regulator');
  addBox(group, [0.38, 0.08, 0.32], [0.4, top + 0.06, 0.46], colors.black, '4 MB flash');
  addBox(group, [0.32, 0.08, 0.25], [-0.55, top + 0.06, 1.64], colors.white, 'reset button');
  addBox(group, [0.32, 0.08, 0.25], [0.48, top + 0.06, 1.64], colors.white, 'flash button');
  addLabel(group, 'NODEMCU', 'ESP8266  /  CH340', [1.72, 0.52], [0, top + 0.22, 0.72], '#dce7df', '#1e3b31');
  return group;
}

function createSmps() {
  const group = new THREE.Group();
  group.name = '5V 2A AC to DC SMPS PCB';
  const width = 4.65;
  const length = 3.72;
  const thickness = 0.14;
  const top = thickness / 2;
  const colors = {
    board: mat(0x176d4d, 0.16, 0.56),
    gold: mat(0xd6a34b, 0.82, 0.24),
    solder: mat(0xc1c8ca, 0.82, 0.27),
    black: mat(0x1d2227, 0.08, 0.42),
    capacitor: mat(0x26394d, 0.16, 0.32),
    transformer: mat(0xd29a37, 0.16, 0.46),
    terminal: mat(0x1b2824, 0.12, 0.52),
    copper: mat(0xb16b36, 0.62, 0.35),
    white: mat(0xe6eadc, 0.12, 0.55),
    coil: mat(0x252729, 0.18, 0.38)
  };

  addBox(group, [width, thickness, length], [0, 0, 0], colors.board, 'SMPS circuit board');
  addBox(group, [1.38, 0.76, 1.26], [-0.58, top + 0.38, -0.04], colors.transformer, 'switching transformer');
  addLabel(group, '5V / 2A', 'AC TO DC  /  SMPS', [1.08, 0.84], [-0.58, top + 0.77, -0.04], '#d8a347', '#332515');

  addCylinder(group, 0.34, 0.88, [1.25, top + 0.44, -0.72], colors.capacitor, 20);
  addCylinder(group, 0.25, 0.68, [1.38, top + 0.34, 0.62], colors.capacitor, 20);
  addCylinder(group, 0.19, 0.52, [-1.43, top + 0.26, 0.68], colors.capacitor, 18);
  addBox(group, [0.32, 0.3, 0.62], [-1.38, top + 0.15, -0.56], colors.black, 'power switching IC');
  addBox(group, [0.88, 0.33, 0.72], [0.6, top + 0.16, 0.54], colors.coil, 'inductor');
  addBox(group, [0.12, 0.12, 1.08], [-1.98, top + 0.04, 0], colors.copper, 'copper winding');
  addBox(group, [0.12, 0.12, 1.08], [1.98, top + 0.04, 0], colors.copper, 'copper winding');

  addBox(group, [1.02, 0.54, 0.42], [0, top + 0.27, 1.54], colors.terminal, 'AC input terminal');
  addBox(group, [1.02, 0.54, 0.42], [0, top + 0.27, -1.54], colors.terminal, 'DC output terminal');
  [-0.28, 0.28].forEach((x) => {
    addCylinder(group, 0.12, 0.09, [x, top + 0.59, 1.54], colors.solder, 16);
    addCylinder(group, 0.12, 0.09, [x, top + 0.59, -1.54], colors.solder, 16);
  });
  addLabel(group, 'AC INPUT', 'L  /  N', [0.75, 0.34], [0, top + 0.553, 1.54], '#d9dfda', '#24332c');
  addLabel(group, '5V OUTPUT', '+  /  -', [0.78, 0.34], [0, top + 0.553, -1.54], '#d9dfda', '#24332c');
  addLabel(group, 'PRIMARY', 'ISOLATION', [0.82, 0.4], [1.5, top + 0.02, 0.1], '#d9dfda', '#315144');
  return group;
}

export function createHardwareModel(modelId) {
  if (modelId === 'esp32-30pin') return createEsp32();
  if (modelId === 'esp8266-nodemcu') return createEsp8266();
  if (modelId === 'smps-5v') return createSmps();
  throw new Error('Unknown hardware model: ' + modelId);
}
