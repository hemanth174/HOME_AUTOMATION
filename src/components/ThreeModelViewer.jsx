'use client';

import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createStudioEnvMap } from './three-model-viewer/environment';
import { disposeMaterial } from './three-model-viewer/materials';
import { loadModel } from './three-model-viewer/modelLoaders';
import { createHardwareModel } from './three-model-viewer/productModels';
import { getOnlineHardwareModel } from './three-model-viewer/onlineModels';

const MODEL_IDS = ['pcb', 'esp32-30pin', 'esp8266-nodemcu', 'smps-5v'];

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
      const baseOpacity = material.userData.hardwareBaseOpacity;
      material.opacity = baseOpacity * value;
      material.transparent = material.userData.hardwareBaseTransparent || value < 0.999;
      material.depthWrite = value < 0.999 ? false : material.userData.hardwareBaseDepthWrite;
    });
  });
}

export default function ThreeModelViewer({ activeModel = 'pcb', autoRotate = false, rotateSpeed = 0.0015 }) {
  const containerRef = useRef(null);
  const modelStateRef = useRef(null);
  const transitionRef = useRef(null);
  const activeModelRef = useRef(activeModel);
  const currentModelRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  activeModelRef.current = activeModel;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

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
      console.error('WebGL Initialization failed:', err);
      setError('WebGL is not supported or enabled in this browser.');
      setLoading(false);
      return;
    }

    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.25;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.useLegacyLights = false;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.075;
    controls.enablePan = false;
    controls.minDistance = 5.6;
    controls.maxDistance = 17;
    controls.maxPolarAngle = Math.PI * 0.9;
    controls.target.set(0, 0, 0);

    scene.environment = createStudioEnvMap(renderer);
    scene.add(new THREE.AmbientLight(0xffffff, 0.34));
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
        duration: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260
      };
      currentModelRef.current = modelId;
    };

    const addModel = (modelId, object) => {
      if (disposed) {
        object.traverse((child) => {
          if (child.geometry) child.geometry.dispose();
          if (child.material) (Array.isArray(child.material) ? child.material : [child.material]).forEach(disposeMaterial);
        });
        return;
      }

      const bounds = new THREE.Box3().setFromObject(object);
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const maxDimension = Math.max(size.x, size.y, size.z) || 1;
      object.position.sub(center);

      const normalized = new THREE.Group();
      normalized.rotation.set(0.28, -0.48, 0.02);
      normalized.scale.setScalar(5.25 / maxDimension);
      normalized.add(object);
      normalized.userData.modelId = modelId;
      normalized.userData.fadeOpacity = 0;
      stage.add(normalized);
      models.set(modelId, normalized);
      setGroupOpacity(normalized, 0);

      if (activeModelRef.current === modelId) {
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
      markComplete(true);
    };

    loadModel({
      modelType: 'pcb-custom',
      modelPath: '/models/pcb_custom_front.png',
      onLoad: (object) => addModel('pcb', object),
      onError: (message) => failModel('pcb', message)
    });

    ['esp32-30pin', 'esp8266-nodemcu'].forEach((modelId) => {
      try {
        const asset = getOnlineHardwareModel(modelId);
        loadModel({
          modelType: 'glb',
          modelPath: asset.modelPath,
          onLoad: (object) => {
            object.rotation.x = asset.coordinateRotationX || 0;
            object.userData.sourcePage = asset.sourcePage;
            addModel(modelId, object);
          },
          onError: (message) => failModel(modelId, message)
        });
      } catch (err) {
        failModel(modelId, err?.message || 'Unable to load online model');
      }
    });

    try {
      addModel('smps-5v', createHardwareModel('smps-5v'));
    } catch (err) {
      failModel('smps-5v', err?.message || 'Unable to load model');
    }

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

    let animationFrameId = 0;
    const reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const animate = (now) => {
      animationFrameId = requestAnimationFrame(animate);
      if (autoRotate && !reduceMotion) stage.rotation.y += rotateSpeed;

      const transition = transitionRef.current;
      if (transition) {
        const rawProgress =
          transition.duration === 0
            ? 1
            : Math.min(1, (now - transition.startedAt) / transition.duration);
        const fadeOutBoundary = 0.44;

        if (rawProgress <= fadeOutBoundary) {
          const fadeOutProgress =
            1 - Math.pow(1 - rawProgress / fadeOutBoundary, 3);
          models.forEach((group, id) => {
            const start = transition.fromWeights.get(id) || 0;
            setGroupOpacity(group, start * (1 - fadeOutProgress));
          });
        } else {
          const fadeInProgress =
            (rawProgress - fadeOutBoundary) / (1 - fadeOutBoundary);
          const easedFadeIn = 1 - Math.pow(1 - fadeInProgress, 3);
          models.forEach((group, id) =>
            setGroupOpacity(group, id === transition.targetId ? easedFadeIn : 0),
          );
        }

        if (rawProgress >= 1) {
          models.forEach((group, id) =>
            setGroupOpacity(group, id === transition.targetId ? 1 : 0),
          );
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
      scene.traverse((object3d) => {
        if (!object3d.isMesh && !object3d.isLineSegments) return;
        if (object3d.geometry) object3d.geometry.dispose();
        if (object3d.material) (Array.isArray(object3d.material) ? object3d.material : [object3d.material]).forEach(disposeMaterial);
      });
      if (scene.environment) scene.environment.dispose();
      if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
      renderer.dispose();
      modelStateRef.current = null;
      transitionRef.current = null;
    };
  }, [autoRotate, rotateSpeed]);

  useEffect(() => {
    const state = modelStateRef.current;
    if (state?.models.has(activeModel)) {
      const model = state.models.get(activeModel);
      if (model.userData.fadeOpacity === undefined) setGroupOpacity(model, 0);
      if (currentModelRef.current !== activeModel) {
        const fromWeights = new Map();
        state.models.forEach((group, id) => fromWeights.set(id, group.userData.fadeOpacity || 0));
        transitionRef.current = {
          fromWeights,
          targetId: activeModel,
          startedAt: performance.now(),
          duration: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260
        };
        currentModelRef.current = activeModel;
      }
    }
  }, [activeModel]);

  return (
    <div className="relative w-full h-full min-h-[300px]" aria-label="Interactive hardware models">
      <div ref={containerRef} className="absolute inset-0 w-full h-full outline-none" />
      {loading && !error && <div className="absolute inset-0 flex flex-col items-center justify-center bg-lp-bg/40 backdrop-blur-sm z-20 pointer-events-none transition-all duration-300">
        <div className="relative flex items-center justify-center"><div className="w-12 h-12 rounded-full border-2 border-lp-primary-container/20 border-t-lp-primary-container animate-spin" /><div className="absolute w-2 h-2 rounded-full bg-lp-primary-container animate-pulse" /></div>
        <span className="mt-4 font-label-caps text-[10px] text-lp-primary-container tracking-[0.25em] uppercase font-bold animate-pulse">Loading 3D hardware...</span>
      </div>}
      {error && <div className="absolute inset-0 flex items-center justify-center bg-lp-bg/60 z-20 p-6">
        <div className="max-w-md w-full rounded-lg border border-status-critical/30 bg-lp-surface-lowest p-6 shadow-2xl flex flex-col items-center text-center">
          <span className="material-symbols-outlined text-status-critical text-4xl mb-3">warning</span>
          <h4 className="text-sm font-label-caps text-white font-bold uppercase tracking-wider mb-2">3D Viewer Unavailable</h4>
          <p className="text-xs text-lp-on-surface-variant leading-relaxed mb-4">{error} Please reload the page to try again.</p>
          <button onClick={() => window.location.reload()} className="px-4 py-2 border border-lp-outline hover:bg-white/5 transition-all text-[10px] font-label-caps text-white font-bold rounded cursor-pointer">Reload</button>
        </div>
      </div>}
    </div>
  );
}
