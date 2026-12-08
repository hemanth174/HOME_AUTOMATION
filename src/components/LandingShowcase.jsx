'use client';

import { useState } from 'react';
import dynamic from 'next/dynamic';

const ThreeModelViewer = dynamic(() => import('./ThreeModelViewer'), { ssr: false });

const modelSource = 'https://www.innerscene.com/tools/library/3d-parts/esp32-devkit-board-bef73658';

export default function LandingShowcase() {
  const [activeModel, setActiveModel] = useState('pcb');
  const isPcb = activeModel === 'pcb';

  return (
    <section className="relative overflow-hidden border-t border-lp-outline-variant bg-lp-surface-lowest px-5 py-12 md:px-6 md:py-24 lg:px-24" id="showcase3d">
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-2/3 w-2/3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-lp-secondary/5 blur-[140px]" />

      <div className="relative z-10 mx-auto mb-12 max-w-3xl text-center md:mb-16">
        <div className="mb-4 inline-block rounded-full border border-lp-secondary/30 bg-lp-secondary/5 px-3 py-1">
          <span className="font-label-caps text-[10px] uppercase tracking-[0.2em] text-lp-secondary">
            Interactive 3D Explorer
          </span>
        </div>
        <h2 className="mb-4 font-headline-md text-4xl font-extrabold text-white">
          Explore the VikaTech hardware
        </h2>
        <p className="mx-auto max-w-xl font-body-md text-sm leading-relaxed text-lp-on-surface-variant">
          Switch between the custom VikaTech PCB and the ESP32 DevKit. Drag to
          rotate either model and scroll to zoom in.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={() => setActiveModel('pcb')}
            aria-pressed={isPcb}
            className={`rounded border px-4 py-2 font-label-caps text-xs font-bold transition ${isPcb
              ? 'border-lp-primary-container bg-lp-primary-container text-lp-on-primary-container'
              : 'border-lp-outline-variant bg-lp-surface-low text-lp-on-surface-variant hover:text-white'
              }`}
          >
            Custom VikaTech PCB
          </button>
          <button
            type="button"
            onClick={() => setActiveModel('esp32-devkit')}
            aria-pressed={!isPcb}
            className={`rounded border px-4 py-2 font-label-caps text-xs font-bold transition ${!isPcb
              ? 'border-lp-secondary bg-lp-secondary text-white'
              : 'border-lp-outline-variant bg-lp-surface-low text-lp-on-surface-variant hover:text-white'
              }`}
          >
            ESP32 DevKit
          </button>
        </div>
      </div>

      <div className="relative z-10 mx-auto grid max-w-5xl grid-cols-1 items-center gap-8 lg:grid-cols-12">
        <div className="relative rounded-2xl border border-lp-outline-variant bg-lp-surface-low/60 p-2 shadow-2xl lg:col-span-8">
          <div className="absolute left-4 top-4 z-10 flex gap-2">
            <span className="select-none rounded border border-lp-outline-variant bg-white/90 px-2 py-0.5 font-label-caps text-[9px] uppercase tracking-wide text-blue-950">
              {isPcb ? 'VikaTech PCB' : 'ESP32 DevKit'}
            </span>
            <span className="select-none rounded border border-lp-outline-variant bg-white/90 px-2 py-0.5 font-label-caps text-[9px] uppercase tracking-wide text-blue-800">
              Drag to orbit
            </span>
          </div>
          <div className="relative aspect-[4/3] min-h-[280px] w-full overflow-hidden rounded-xl bg-[#dce8f5] md:min-h-[450px]">
            <ThreeModelViewer
              activeModel={activeModel}
              modelPath="/models/esp32-devkit-board.glb"
              autoRotate
              rotateSpeed={0.0012}
            />
          </div>
        </div>

        <div className="flex flex-col gap-5 lg:col-span-4">
          <div className="border-b border-lp-outline-variant pb-4">
            <span className="font-label-caps text-xs uppercase tracking-wider text-lp-secondary">
              {isPcb ? 'Board model v4.2' : '3D model · CC0'}
            </span>
            <h3 className="mt-1 font-headline-sm text-2xl font-bold text-white">
              {isPcb ? 'Custom VikaTech Switchboard PCB' : 'ESP32 Development Board'}
            </h3>
          </div>
          <p className="font-body-md text-sm leading-relaxed text-lp-on-surface-variant">
            {isPcb
              ? 'The VikaTech PCB brings relay outputs and switch inputs together inside each switchboard node.'
              : 'A generic ESP32 DevKit model for exploring the radio module, USB interface, and pin headers.'}
          </p>
          {!isPcb && (
            <a
              href={modelSource}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 text-sm font-semibold text-lp-secondary underline decoration-lp-outline-variant underline-offset-4 transition hover:text-white"
            >
              View model source <span aria-hidden="true">↗</span>
            </a>
          )}
        </div>
      </div>
    </section>
  );
}
