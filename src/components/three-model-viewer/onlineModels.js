export const ONLINE_HARDWARE_MODELS = {
  'esp32-30pin': {
    modelPath: 'https://www.innerscene.com/api/library/esp32-devkit-board-bef73658/download',
    sourcePage: 'https://www.innerscene.com/tools/library/3d-parts/esp32-devkit-board-bef73658',
    coordinateRotationX: -Math.PI / 2
  },
  'esp8266-nodemcu': {
    modelPath: 'https://www.innerscene.com/api/library/nodemcu-compatible-esp8266-wi-fi-development-board-0b650e85/download',
    sourcePage: 'https://www.innerscene.com/tools/library/3d-parts/nodemcu-compatible-esp8266-wi-fi-development-board-0b650e85',
    coordinateRotationX: -Math.PI / 2
  }
};

export function getOnlineHardwareModel(modelId) {
  const model = ONLINE_HARDWARE_MODELS[modelId];
  if (!model) throw new Error('No online hardware model is configured for ' + modelId);
  return model;
}
