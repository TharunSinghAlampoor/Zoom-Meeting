import { useEffect, useRef, useState } from 'react';

function disposeObjectTree(root) {
  if (!root) {
    return;
  }
  root.traverse((obj) => {
    if (obj.geometry) {
      obj.geometry.dispose();
    }
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((mat) => {
        if (!mat) {
          return;
        }
        Object.keys(mat).forEach((key) => {
          const val = mat[key];
          if (val && typeof val === 'object' && val.isTexture && typeof val.dispose === 'function') {
            val.dispose();
          }
        });
        mat.dispose();
      });
    }
  });
}

/**
 * Apple-studio styled 3D WebGL background directly tailored to video meetings:
 * - Sculpted 3D floating video-call display frame with 4 recessed video tile planes & top camera lens
 * - Concentric expanding 3D audio soundwave rings
 * - Floating 3D glass chat bubbles & screen-share planes at varied depths
 * - Smooth desktop mouse parallax + velocity drift, reduced density on <768px,
 *   tab-hidden pause, prefers-reduced-motion static frame, and WebGL graceful fallback.
 */
export function ThreeProjectBackground() {
  const containerRef = useRef(null);
  const [webglUnavailable, setWebglUnavailable] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof window === 'undefined') {
      return undefined;
    }

    let cancelled = false;
    let rafId = null;
    let renderer = null;
    let scene = null;
    const cleanups = [];

    (async () => {
      try {
        const [THREE, roundedBoxModule] = await Promise.all([
          import('three'),
          import('three/examples/jsm/geometries/RoundedBoxGeometry.js'),
        ]);

        if (cancelled || !containerRef.current) {
          return;
        }

        const { RoundedBoxGeometry } = roundedBoxModule;
        const width = window.innerWidth || 1280;
        const height = window.innerHeight || 720;

        try {
          renderer = new THREE.WebGLRenderer({
            antialias: true,
            alpha: true,
            powerPreference: 'high-performance',
          });
        } catch {
          setWebglUnavailable(true);
          return;
        }

        if (!renderer || !renderer.getContext()) {
          renderer?.dispose?.();
          setWebglUnavailable(true);
          return;
        }

        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(width, height);
        renderer.setClearColor(0x000000, 0);

        const canvas = renderer.domElement;
        canvas.style.display = 'block';
        canvas.style.width = '100%';
        canvas.style.height = '100%';
        canvas.style.pointerEvents = 'none';
        container.innerHTML = '';
        container.appendChild(canvas);

        scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(44, width / height, 0.1, 100);
        camera.position.set(0, 0.15, 9.2);

        // Clean Apple studio three-point lighting over #F5F5F7
        const ambient = new THREE.AmbientLight(0xffffff, 1.45);
        scene.add(ambient);

        const keyLight = new THREE.DirectionalLight(0xffffff, 2.0);
        keyLight.position.set(6, 7, 8);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight(0xeef4ff, 1.15);
        fillLight.position.set(-6, -3, 5);
        scene.add(fillLight);

        const rimLight = new THREE.PointLight(0x0071e3, 1.8, 22);
        rimLight.position.set(4, 2.5, 4);
        scene.add(rimLight);

        const stageGroup = new THREE.Group();
        scene.add(stageGroup);

        // 1. Primary 3D Sculpted Video Call Frame (Aluminum/Graphite bezel + floating grid tiles)
        const displayGroup = new THREE.Group();
        stageGroup.add(displayGroup);

        const frameGeo = new RoundedBoxGeometry(3.6, 2.35, 0.14, 4, 0.16);
        const frameMat = new THREE.MeshStandardMaterial({
          color: 0x1d1d1f,
          roughness: 0.28,
          metalness: 0.55,
          transparent: true,
          opacity: 0.88,
        });
        const frameMesh = new THREE.Mesh(frameGeo, frameMat);
        displayGroup.add(frameMesh);

        const glassGeo = new RoundedBoxGeometry(3.38, 2.12, 0.04, 3, 0.1);
        const glassMat = new THREE.MeshStandardMaterial({
          color: 0xffffff,
          roughness: 0.18,
          metalness: 0.1,
          transparent: true,
          opacity: 0.82,
        });
        const glassMesh = new THREE.Mesh(glassGeo, glassMat);
        glassMesh.position.z = 0.08;
        displayGroup.add(glassMesh);

        // Top Apple-Blue Camera Aperture Lens on the Display Bezel
        const cameraRingGeo = new THREE.TorusGeometry(0.065, 0.018, 12, 32);
        const cameraRingMat = new THREE.MeshBasicMaterial({ color: 0x0071e3 });
        const cameraRing = new THREE.Mesh(cameraRingGeo, cameraRingMat);
        cameraRing.position.set(0, 1.09, 0.1);
        displayGroup.add(cameraRing);

        // Four subtle floating 3D participant tiles inside the call frame
        const tileGeo = new RoundedBoxGeometry(1.48, 0.88, 0.06, 3, 0.08);
        const tileOffsets = [
          [-0.79, 0.48, 0x0071e3, 0.24],
          [0.79, 0.48, 0xd2d2d7, 0.65],
          [-0.79, -0.48, 0xe5e5ea, 0.72],
          [0.79, -0.48, 0x1d1d1f, 0.18],
        ];
        const tileMeshes = tileOffsets.map(([tx, ty, color, opacity], idx) => {
          const tMat = new THREE.MeshStandardMaterial({
            color,
            roughness: 0.3,
            metalness: 0.15,
            transparent: true,
            opacity,
          });
          const tMesh = new THREE.Mesh(tileGeo, tMat);
          tMesh.position.set(tx, ty, 0.14 + (idx % 2) * 0.04);
          displayGroup.add(tMesh);
          return { mesh: tMesh, baseZ: tMesh.position.z, phase: idx * 1.1 };
        });

        // 2. Expanding 3D Voice/Audio Resonance Rings framing the centered stage
        const waveRings = [];
        for (let i = 0; i < 3; i += 1) {
          const ringGeo = new THREE.TorusGeometry(2.7 + i * 0.55, 0.015, 14, 96);
          const ringMat = new THREE.MeshBasicMaterial({
            color: i === 0 ? 0xd85a43 : i === 1 ? 0x0b5cff : 0x7fa697,
            transparent: true,
            opacity: 0.34 - i * 0.06,
          });
          const ring = new THREE.Mesh(ringGeo, ringMat);
          ring.rotation.x = Math.PI * (0.14 + i * 0.08);
          ring.rotation.y = Math.PI * (-0.12 + i * 0.1);
          ring.position.z = -0.35;
          stageGroup.add(ring);
          waveRings.push({
            mesh: ring,
            baseOpacity: 0.34 - i * 0.06,
            phase: i * 1.6,
            speed: 0.24 + i * 0.06,
          });
        }

        // 3. Orbiting 3D Floating Video & Chat Glass Cards framed symmetrically outside centered auth card
        const isSmallViewport = width < 768;
        const cardSpecs = [
          { w: 1.15, h: 0.72, d: 0.08, color: 0x0b5cff, opacity: 0.22, x: -3.65, y: 1.35, z: -0.45 },
          { w: 1.02, h: 0.6, d: 0.07, color: 0xd85a43, opacity: 0.2, x: 3.65, y: -1.15, z: 0.25 },
          { w: 0.92, h: 0.54, d: 0.06, color: 0x7fa697, opacity: 0.26, x: -3.45, y: -1.35, z: -0.65 },
          { w: 1.1, h: 0.66, d: 0.08, color: 0xd9b15f, opacity: 0.24, x: 3.55, y: 1.45, z: -0.5 },
        ];
        const floatingCards = (isSmallViewport ? cardSpecs.slice(0, 2) : cardSpecs).map((spec, idx) => {
          const geo = new RoundedBoxGeometry(spec.w, spec.h, spec.d, 3, 0.1);
          const mat = new THREE.MeshStandardMaterial({
            color: spec.color,
            roughness: 0.25,
            metalness: 0.2,
            transparent: true,
            opacity: spec.opacity,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.position.set(spec.x, spec.y, spec.z);
          stageGroup.add(mesh);
          return {
            mesh,
            basePos: { x: spec.x, y: spec.y, z: spec.z },
            phase: idx * 1.4,
          };
        });

        // 4. Subtle Spatial Depth Dust Particles (reduced on <768px mobile)
        const particleCount = isSmallViewport ? 36 : 96;
        const particlePositions = new Float32Array(particleCount * 3);
        for (let i = 0; i < particleCount; i += 1) {
          particlePositions[i * 3] = (Math.random() - 0.5) * 18;
          particlePositions[i * 3 + 1] = (Math.random() - 0.5) * 11;
          particlePositions[i * 3 + 2] = (Math.random() - 0.5) * 7 - 2;
        }
        const particleGeo = new THREE.BufferGeometry();
        particleGeo.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
        const particleMat = new THREE.PointsMaterial({
          color: 0x86868b,
          size: 0.05,
          transparent: true,
          opacity: 0.38,
        });
        const particles = new THREE.Points(particleGeo, particleMat);
        scene.add(particles);

        const updatePlacement = (w, h) => {
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));

          if (w < 768) {
            stageGroup.position.set(0, 0.45, -2.2);
            stageGroup.scale.setScalar(0.62);
          } else if (w < 1024) {
            stageGroup.position.set(0, 0.08, -1.2);
            stageGroup.scale.setScalar(0.82);
          } else {
            stageGroup.position.set(0, 0.05, -0.5);
            stageGroup.scale.setScalar(1.0);
          }
        };
        updatePlacement(width, height);

        const motionMq = window.matchMedia('(prefers-reduced-motion: reduce)');
        const fineMq = window.matchMedia('(hover: hover) and (pointer: fine)');
        const isTouch = () =>
          !fineMq.matches || ('ontouchstart' in window && navigator.maxTouchPoints > 0);

        const mouseTarget = { x: 0, y: 0 };
        const onMouseMove = (e) => {
          if (isTouch() || motionMq.matches) {
            return;
          }
          const nx = e.clientX / (window.innerWidth || 1) - 0.5;
          const ny = e.clientY / (window.innerHeight || 1) - 0.5;
          mouseTarget.x = nx * 0.85;
          mouseTarget.y = -ny * 0.55;
        };
        window.addEventListener('mousemove', onMouseMove, { passive: true });
        cleanups.push(() => window.removeEventListener('mousemove', onMouseMove));

        const onResize = () => {
          updatePlacement(window.innerWidth || 1280, window.innerHeight || 720);
        };
        window.addEventListener('resize', onResize);
        cleanups.push(() => window.removeEventListener('resize', onResize));

        let elapsed = 0;
        let lastTime = performance.now();

        const applyFrame = (t) => {
          displayGroup.rotation.y = Math.sin(t * 0.42) * 0.24 - 0.18;
          displayGroup.rotation.x = Math.cos(t * 0.36) * 0.1 + 0.05;
          displayGroup.position.y = Math.sin(t * 0.85) * 0.16;

          tileMeshes.forEach((item) => {
            item.mesh.position.z = item.baseZ + Math.sin(t * 1.4 + item.phase) * 0.04;
          });

          waveRings.forEach((ringItem, idx) => {
            const pulse = 1 + Math.sin(t * 1.1 + ringItem.phase) * 0.035;
            ringItem.mesh.scale.setScalar(pulse);
            ringItem.mesh.rotation.z = (idx % 2 === 0 ? 1 : -1) * t * ringItem.speed;
            ringItem.mesh.material.opacity =
              ringItem.baseOpacity * (0.78 + Math.sin(t * 1.2 + ringItem.phase) * 0.22);
          });

          floatingCards.forEach((card, idx) => {
            card.mesh.position.y = card.basePos.y + Math.sin(t * 0.75 + card.phase) * 0.22;
            card.mesh.position.x = card.basePos.x + Math.cos(t * 0.55 + card.phase) * 0.14;
            card.mesh.rotation.y = Math.sin(t * 0.5 + card.phase) * 0.25;
            card.mesh.rotation.x = Math.cos(t * 0.45 + idx) * 0.14;
          });

          particles.rotation.y = t * 0.02;

          if (!isTouch() && !motionMq.matches) {
            camera.position.x += (mouseTarget.x - camera.position.x) * 0.045;
            camera.position.y += (mouseTarget.y + 0.15 - camera.position.y) * 0.045;
          } else {
            camera.position.x += (0 - camera.position.x) * 0.045;
            camera.position.y += (0.15 - camera.position.y) * 0.045;
          }
          camera.lookAt(stageGroup.position.x * 0.2, 0, 0);
        };

        const renderStatic = () => {
          applyFrame(0.8);
          renderer.render(scene, camera);
        };

        const tick = (now) => {
          if (cancelled || document.hidden || motionMq.matches) {
            rafId = null;
            return;
          }
          const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
          lastTime = now;
          elapsed += dt;
          applyFrame(elapsed);
          renderer.render(scene, camera);
          rafId = window.requestAnimationFrame(tick);
        };

        const startLoop = () => {
          if (cancelled || document.hidden || motionMq.matches || rafId !== null) {
            return;
          }
          lastTime = performance.now();
          rafId = window.requestAnimationFrame(tick);
        };

        const stopLoop = () => {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
            rafId = null;
          }
        };

        const onVisibility = () => {
          if (document.hidden) {
            stopLoop();
          } else if (motionMq.matches) {
            renderStatic();
          } else {
            startLoop();
          }
        };
        document.addEventListener('visibilitychange', onVisibility);
        cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));

        const onMotionChange = () => {
          if (motionMq.matches) {
            stopLoop();
            renderStatic();
          } else if (!document.hidden) {
            startLoop();
          }
        };
        motionMq.addEventListener('change', onMotionChange);
        cleanups.push(() => motionMq.removeEventListener('change', onMotionChange));

        cleanups.push(() => stopLoop());

        if (motionMq.matches) {
          renderStatic();
        } else {
          startLoop();
        }
      } catch {
        setWebglUnavailable(true);
      }
    })();

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      cleanups.forEach((fn) => {
        try {
          fn();
        } catch {
          // Ignore unmount cleanup error
        }
      });
      if (scene) {
        disposeObjectTree(scene);
      }
      if (renderer) {
        try {
          renderer.dispose();
          if (renderer.domElement && renderer.domElement.parentNode === container) {
            container.removeChild(renderer.domElement);
          }
        } catch {
          // Ignore renderer disposal errors
        }
      }
      container.innerHTML = '';
    };
  }, []);

  if (webglUnavailable) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="za-bg-3d-canvas pointer-events-none fixed inset-0 z-[2] opacity-95 max-md:opacity-45"
      style={{ pointerEvents: 'none' }}
    />
  );
}
