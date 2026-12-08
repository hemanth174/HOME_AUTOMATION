'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createStudioEnvMap } from './three-model-viewer/environment';
import { disposeMaterial } from './three-model-viewer/materials';
import { loadModel } from './three-model-viewer/modelLoaders';

const MODEL_IDS = ['pcb', 'esp32-devkit'];
const DEFAULT_MODEL_ROTATION = [0.28, -0.48, 0.02];

function setGroupOpacity(group, opacity) {
  const value = THREE.MathUtils.clamp(opacity, 0, 1);
  group.userData.fadeOpacity = value;
  group.visible = value > 0.001;

  group.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = value > 0.98;
    child.receiveShadow = value > 0.98;
    const materials = Array.isArray(child.material) ? child.material : [child.material];
    materials.forEach((material) => {
      if (!material) return;
      if (material.userData.hardwareBaseOpacity === undefined) {
        material.userData.hardwareBaseOpacity = material.opacity;
        material.userData.hardwareBaseTransparent = material.transparent;
        material.userData.hardwareBaseDepthWrite = material.depthWrite;
      }
      material.opacity = material.userData.hardwareBaseOpacity * value;
      material.transparent = material.userData.hardwareBaseTransparent || value < 0.999;
      material.depthWrite = value < 0.999 ? false : material.userData.hardwareBaseDepthWrite;
    });
  });
}

function disposeObject(object) {
  object.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      (Array.isArray(child.material) ? child.material : [child.material]).forEach(disposeMaterial);
    }
  });
}

export default function ThreeModelViewer({
  activeModel = 'pcb',
  autoRotate = false,
  autoRotateRange = 0,
  rotateSpeed = 0.0012,
  modelPath = '/models/esp32-devkit-board.glb',
  modelRotation = DEFAULT_MODEL_ROTATION,
  modelSize = 5.25,
  fallbackSrc,
  fallbackAlt = 'Static hardware model preview',
  ariaLabel = 'Interactive VikaTech PCB and ESP32 models',
  onFallbackChange,
}) {
  const containerRef = useRef(null);
  const modelStateRef = useRef(null);
  const transitionRef = useRef(null);
  const activeModelRef = useRef(activeModel);
  const currentModelRef = useRef(null);
  const failedModelsRef = useRef(new Set());
  const webglUnavailableRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  activeModelRef.current = activeModel;

  useEffect(() => {
    onFallbackChange?.(Boolean(error));
  }, [error, onFallbackChange]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setLoading(true);
    setError(null);
    failedModelsRef.current = new Set();
    webglUnavailableRef.current = false;

    const width = container.clientWidth || 400;
    const height = container.clientHeight || 400;
    const scene = new THREE.Scene();
    scene.background = null;
    const camera = new THREE.PerspectiveCamera(43, width / height, 0.1, 100);
    camera.position.set(0, 2.4, 9.8);

    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (err) {
      console.error('WebGL initialization failed:', err);
      webglUnavailableRef.current = true;
      setError('WebGL is not supported or enabled in this browser.');
      setLoading(false);
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.2;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.useLegacyLights = false;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.enablePan = false;
    controls.minDistance = 4.8;
    controls.maxDistance = 17;
    controls.maxPolarAngle = Math.PI * 0.9;
    controls.target.set(0, 0, 0);

    scene.environment = createStudioEnvMap(renderer);
    scene.add(new THREE.AmbientLight(0xffffff, 0.36));
    const hemisphere = new THREE.HemisphereLight(0xffffff, 0x45566b, 0.8);
    hemisphere.position.set(0, 20, 0);
    scene.add(hemisphere);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.45);
    keyLight.position.set(5, 9, 8);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 25;
    keyLight.shadow.bias = -0.0004;
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xd9e8ff, 0.48);
    fillLight.position.set(-6, 4, -5);
    scene.add(fillLight);
    const rimLight = new THREE.DirectionalLight(0xffffff, 0.65);
    rimLight.position.set(0, 6, -7);
    scene.add(rimLight);

    const stage = new THREE.Group();
    scene.add(stage);
    const models = new Map();
    modelStateRef.current = { models, stage };
    transitionRef.current = null;
    currentModelRef.current = null;

    let completed = 0;
    let failures = 0;
    let disposed = false;
    const markComplete = (failed) => {
      if (failed) failures += 1;
      completed += 1;
      if (completed === MODEL_IDS.length && !disposed) {
        if (failures === MODEL_IDS.length) setError('The hardware models could not be loaded.');
        setLoading(false);
      }
    };

    const beginTransition = (modelId) => {
      const state = modelStateRef.current;
      if (!state || !state.models.has(modelId) || disposed) return;
      if (currentModelRef.current === modelId && !transitionRef.current) return;

      const fromWeights = new Map();
      state.models.forEach((group, id) => fromWeights.set(id, group.userData.fadeOpacity || 0));
      state.models.get(modelId).visible = true;
      transitionRef.current = {
        fromWeights,
        targetId: modelId,
        startedAt: performance.now(),
        duration: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 260,
      };
      currentModelRef.current = modelId;
    };

    const addModel = (modelId, object) => {
      if (disposed) {
        disposeObject(object);
        return;
      }

      const bounds = new THREE.Box3().setFromObject(object);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const maxDimension = Math.max(size.x, size.y, size.z) || 1;
      object.position.sub(center);

      const normalized = new THREE.Group();
      normalized.rotation.set(...modelRotation);
      normalized.scale.setScalar(modelSize / maxDimension);
      normalized.add(object);
      normalized.userData.modelId = modelId;
      normalized.userData.fadeOpacity = 0;
      stage.add(normalized);
      models.set(modelId, normalized);
      setGroupOpacity(normalized, 0);

      if (activeModelRef.current === modelId) {
        setError(null);
        if (currentModelRef.current === null) {
          setGroupOpacity(normalized, 1);
          currentModelRef.current = modelId;
        } else {
          beginTransition(modelId);
        }
      }
      markComplete(false);
    };

    const failModel = (modelId, message) => {
      console.error('3D model load failed:', modelId, message);
      failedModelsRef.current.add(modelId);
      if (activeModelRef.current === modelId) {
        setError(message || 'The selected hardware model could not be loaded.');
        setLoading(false);
      }
      markComplete(true);
    };

    loadModel({
      modelType: 'pcb-custom',
      modelPath: '/models/pcb_custom_front.png',
      onLoad: (object) => addModel('pcb', object),
      onError: (message) => failModel('pcb', message),
    });
    loadModel({
      modelType: 'glb',
      modelPath,
      onLoad: (object) => addModel('esp32-devkit', object),
      onError: (message) => failModel('esp32-devkit', message),
    });

    const resize = () => {
      if (!container.isConnected) return;
      const nextWidth = container.clientWidth;
      const nextHeight = container.clientHeight;
      if (!nextWidth || !nextHeight) return;
      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
    };
    let resizeObserver;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(container);
    } else {
      window.addEventListener('resize', resize, { passive: true });
    }

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let animationFrameId = 0;
    const animate = (now) => {
      animationFrameId = requestAnimationFrame(animate);
      if (autoRotate && !reduceMotion) {
        if (autoRotateRange > 0) {
          stage.rotation.y = Math.sin(now * 0.00012) * autoRotateRange;
        } else {
          stage.rotation.y += rotateSpeed;
        }
      }

      const transition = transitionRef.current;
      if (transition) {
        const rawProgress = transition.duration === 0
          ? 1
          : Math.min(1, (now - transition.startedAt) / transition.duration);
        const fadeOutBoundary = 0.44;

        if (rawProgress <= fadeOutBoundary) {
          const fadeOutProgress = 1 - Math.pow(1 - rawProgress / fadeOutBoundary, 3);
          models.forEach((group, id) => {
            const start = transition.fromWeights.get(id) || 0;
            setGroupOpacity(group, start * (1 - fadeOutProgress));
          });
        } else {
          const fadeInProgress = (rawProgress - fadeOutBoundary) / (1 - fadeOutBoundary);
          const easedFadeIn = 1 - Math.pow(1 - fadeInProgress, 3);
          models.forEach((group, id) => setGroupOpacity(group, id === transition.targetId ? easedFadeIn : 0));
        }

        if (rawProgress >= 1) {
          models.forEach((group, id) => setGroupOpacity(group, id === transition.targetId ? 1 : 0));
          transitionRef.current = null;
        }
      }

      controls.update();
      renderer.render(scene, camera);
    };
    animate(performance.now());

    return () => {
      disposed = true;
      if (animationFrameId) cancelAnimationFrame(animationFrameId);
      if (resizeObserver) resizeObserver.disconnect();
      else window.removeEventListener('resize', resize, { passive: true });
      controls.dispose();
      disposeObject(stage);
      if (scene.environment) scene.environment.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
      renderer.dispose();
      modelStateRef.current = null;
      transitionRef.current = null;
    };
  }, [autoRotate, autoRotateRange, modelPath, modelRotation, modelSize, rotateSpeed]);

  useEffect(() => {
    if (webglUnavailableRef.current) return;
    if (failedModelsRef.current.has(activeModel)) {
      setError('The selected hardware model could not be loaded.');
      setLoading(false);
      return;
    }

    const state = modelStateRef.current;
    if (state?.models.has(activeModel)) setError(null);
    if (state?.models.has(activeModel) && currentModelRef.current !== activeModel) {
      const fromWeights = new Map();
      state.models.forEach((group, id) => fromWeights.set(id, group.userData.fadeOpacity || 0));
      const nextModel = state.models.get(activeModel);
      nextModel.visible = true;
      transitionRef.current = {
        fromWeights,
        targetId: activeModel,
        startedAt: performance.now(),
        duration: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 0 : 260,
      };
      currentModelRef.current = activeModel;
    }
  }, [activeModel]);

  return (
    <div
      className="relative h-full min-h-[300px] w-full"
      role="group"
      aria-label={error && fallbackSrc ? `${ariaLabel}; static image shown because 3D is unavailable` : ariaLabel}
    >
      <div ref={containerRef} className="absolute inset-0 h-full w-full outline-none" />
      {loading && !error && (
        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col items-center justify-center bg-white/30 backdrop-blur-sm">
          <div className="relative flex items-center justify-center">
            <div className="h-12 w-12 animate-spin rounded-full border-2 border-blue-900/15 border-t-blue-900 motion-reduce:animate-none" />
            <div className="absolute h-2 w-2 animate-pulse rounded-full bg-blue-900 motion-reduce:animate-none" />
          </div>
          <span className="mt-4 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-blue-950">
            Loading 3D hardware...
          </span>
        </div>
      )}
      {error && fallbackSrc && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#f0f3f6] p-8">
          <img className="min-h-0 w-full flex-1 object-contain" src={fallbackSrc} alt={fallbackAlt} />
          <span role="status" className="mt-2 text-center text-[9px] font-semibold uppercase tracking-[0.12em] text-slate-600">
            Static preview shown / 3D interaction unavailable
          </span>
        </div>
      )}
      {error && !fallbackSrc && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 p-6">
          <div className="flex w-full max-w-md flex-col items-center rounded-xl border border-blue-900/15 bg-white p-6 text-center shadow-xl">
            <h4 className="mb-2 text-sm font-bold uppercase tracking-wider text-blue-950">3D viewer unavailable</h4>
            <p className="mb-4 text-xs leading-relaxed text-slate-600">{error} Please reload the page to try again.</p>
            <button
              onClick={() => window.location.reload()}
              className="cursor-pointer rounded border border-blue-900/20 px-4 py-2 text-[10px] font-bold uppercase tracking-wider text-blue-950 transition hover:bg-blue-50"
            >
              Reload
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
