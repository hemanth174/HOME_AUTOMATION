import {
  EASE_OUT,
  INTRO_COMPLETE_AT,
  INTRO_STROKE_DURATION,
  INTRO_STROKE_GAP,
  INTRO_WORDMARK_START,
} from "./constants";

export function runLandingIntroTimeline(context) {
  const {
    activeTheme,
    markAccent,
    reducedMotion,
    overlay,
    hero,
    heroPhoto,
    header,
    headerNavItems,
    headerLogo,
    heroTitleRef,
    introFrameRef,
    introLockupRef,
    introMarkRef,
    introWordmarkRef,
    wordmarkMarkerRef,
    introLightSceneRef,
    schedule,
    animate,
    finishIntro,
    revealHeader,
    revealHero,
    isRunning,
    rememberMarkerAnimationFrame,
  } = context;
    schedule(finishIntro, INTRO_COMPLETE_AT + 850);
    const frame = introFrameRef.current;
    const lockup = introLockupRef.current;
    const mark = introMarkRef.current;
    const wordmark = introWordmarkRef.current;
    const marker = wordmarkMarkerRef.current;
    const markPaths = Array.from(
      mark?.querySelectorAll("[data-intro-mark-stroke]") ?? [],
    );
    const markFill = mark?.querySelector("[data-intro-mark-fill]");
    const writingPaths = Array.from(
      wordmark?.querySelectorAll("[data-pen-stroke]") ?? [],
    );
    const handoffBackground =
      activeTheme === "dark" ? "rgba(9, 9, 11, 0)" : "rgba(246, 245, 242, 0)";
    const startingBackground = getComputedStyle(overlay).backgroundColor;

      if (
        !frame ||
        !hero ||
        !lockup ||
        !mark ||
        !wordmark ||
        typeof frame.animate !== "function"
      ) {
        throw new Error("The intro elements are not ready");
      }

      const initialHeroBounds = hero.getBoundingClientRect();
      const introFrameWidth = window.matchMedia("(min-width: 640px)").matches
        ? Math.min(window.innerWidth * 0.48, 760)
        : Math.min(window.innerWidth * 0.82, 420);
      const heroAspectRatio =
        initialHeroBounds.width / Math.max(initialHeroBounds.height, 1);
      Object.assign(frame.style, {
        width: `${introFrameWidth}px`,
        height: `${introFrameWidth / heroAspectRatio}px`,
        maxWidth: "none",
      });

      if (reducedMotion) {
        markPaths.forEach((path) => {
          const pathLength = path.getTotalLength();
          path.style.strokeDasharray = `${pathLength}`;
          path.style.strokeDashoffset = "0";
        });
        writingPaths.forEach((path) => {
          path.style.strokeDasharray = "1";
          path.style.strokeDashoffset = "0";
        });
        if (markFill) markFill.style.opacity = "1";
        if (marker) marker.style.opacity = "0";

        const heroBounds = initialHeroBounds;
        const heroRadius = getComputedStyle(hero).borderRadius;
        Object.assign(frame.style, {
          position: "absolute",
          left: `${heroBounds.left}px`,
          top: `${heroBounds.top}px`,
          width: `${heroBounds.width}px`,
          height: `${heroBounds.height}px`,
          maxWidth: "none",
          transform: "none",
          borderRadius: heroRadius,
          clipPath: `inset(0 round ${heroRadius})`,
        });

        animate(frame, [{ opacity: 0 }, { opacity: 1 }], {
          delay: 850,
          duration: 420,
        });
        animate(header, [{ opacity: 0 }, { opacity: 1 }], {
          delay: 800,
          duration: 280,
        });
        if (activeTheme === "dark" && header) {
          animate(
            header,
            [{ backgroundColor: "#09090b" }, { backgroundColor: "#f6f5f2" }],
            { delay: 850, duration: 520 },
          );
          headerNavItems.forEach((element) => {
            animate(element, [{ color: "#eaf5ec" }, { color: "#334969" }], {
              delay: 850,
              duration: 520,
            });
          });
          if (headerLogo) {
            animate(headerLogo, [{ opacity: 0 }, { opacity: 1 }], {
              delay: 850,
              duration: 520,
            });
          }
        }
        animate(lockup, [{ opacity: 1 }, { opacity: 0 }], {
          delay: 1120,
          duration: 360,
        });
        revealHeader(880, 280, 0);
        revealHero(1120, 360, 0);
        schedule(finishIntro, 2200);
      } else {
        markPaths.forEach((path, index) => {
          const pathLength = path.getTotalLength();
          path.style.strokeDasharray = `${pathLength}`;
          path.style.strokeDashoffset = `${pathLength}`;
          animate(
            path,
            [{ strokeDashoffset: pathLength }, { strokeDashoffset: 0 }],
            { delay: index * 65, duration: 260, easing: "linear" },
          );
        });
        if (markFill) {
          animate(markFill, [{ opacity: 0 }, { opacity: 1 }], {
            delay: 430,
            duration: 330,
          });
        }

        const strokeStep = INTRO_STROKE_DURATION + INTRO_STROKE_GAP;
        const pathLengths = writingPaths.map((path) => path.getTotalLength());
        writingPaths.forEach((path, index) => {
          path.style.strokeDasharray = "1";
          path.style.strokeDashoffset = "1";
          animate(path, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
            delay: INTRO_WORDMARK_START + index * strokeStep,
            duration: INTRO_STROKE_DURATION,
            easing: "linear",
          });
        });
        const writingDoneAt = writingPaths.length
          ? INTRO_WORDMARK_START +
            (writingPaths.length - 1) * strokeStep +
            INTRO_STROKE_DURATION
          : INTRO_WORDMARK_START;
        if (marker && writingPaths.length) {
          marker.setAttribute("fill", markAccent);
          const writingStartAt = performance.now() + INTRO_WORDMARK_START;
          const updateMarker = (now) => {
            if (!isRunning()) {
              marker.setAttribute("opacity", "0");
              return;
            }
            const elapsed = now - writingStartAt;
            if (elapsed < 0) {
              marker.setAttribute("opacity", "0");
            } else if (elapsed < writingDoneAt - INTRO_WORDMARK_START) {
              const pathIndex = Math.min(
                Math.floor(elapsed / strokeStep),
                writingPaths.length - 1,
              );
              const strokeElapsed = Math.min(
                Math.max(elapsed - pathIndex * strokeStep, 0),
                INTRO_STROKE_DURATION,
              );
              const point = writingPaths[pathIndex].getPointAtLength(
                pathLengths[pathIndex] *
                  (strokeElapsed / INTRO_STROKE_DURATION),
              );
              marker.setAttribute("cx", `${point.x}`);
              marker.setAttribute("cy", `${point.y}`);
              marker.setAttribute("opacity", strokeElapsed > 0 ? "1" : "0");
            } else {
              marker.setAttribute("opacity", "0");
              return;
            }
            rememberMarkerAnimationFrame(window.requestAnimationFrame(updateMarker));
          };
          rememberMarkerAnimationFrame(window.requestAnimationFrame(updateMarker));
        }

        animate(
          lockup,
          [
            { transform: "translate3d(0, 0, 0)" },
            { transform: "translate3d(0, -18px, 0)" },
          ],
          {
            delay: 800,
            duration: 1350,
            easing: "cubic-bezier(0.45, 0, 0.2, 1)",
          },
        );

        animate(
          overlay,
          [
            { backgroundColor: startingBackground },
            { backgroundColor: handoffBackground },
          ],
          { delay: 6250, duration: 250 },
        );
        animate(
          frame,
          [
            {
              opacity: 0,
              clipPath: "inset(0 48% 0 48% round 28px)",
              transform: "scale(0.94)",
            },
            {
              opacity: 1,
              clipPath: "inset(0 0 0 0 round 28px)",
              transform: "scale(1)",
            },
          ],
          { delay: 2350, duration: 1500 },
        );
        animate(header, [{ opacity: 0 }, { opacity: 1 }], {
          delay: 2350,
          duration: 560,
        });
        revealHeader(2350, 560, -12);
        revealHero(5250, 430, 14);
        if (heroPhoto) {
          animate(heroPhoto, [{ opacity: 0 }, { opacity: 1 }], {
            delay: 4500,
            duration: 1500,
          });
        }
        if (activeTheme === "dark" && header) {
          animate(
            header,
            [{ backgroundColor: "#09090b" }, { backgroundColor: "#f6f5f2" }],
            { delay: 4500, duration: 1500 },
          );
          headerNavItems.forEach((element) => {
            animate(element, [{ color: "#eaf5ec" }, { color: "#334969" }], {
              delay: 4500,
              duration: 1500,
            });
          });
          if (headerLogo) {
            animate(headerLogo, [{ opacity: 0 }, { opacity: 1 }], {
              delay: 4500,
              duration: 1500,
            });
          }
        }

        schedule(() => {
          const frameBounds = frame.getBoundingClientRect();
          const heroBounds = hero.getBoundingClientRect();
          const heroRadius = Number.parseFloat(
            getComputedStyle(hero).borderTopLeftRadius,
          );
          const translateX =
            heroBounds.left +
            heroBounds.width / 2 -
            (frameBounds.left + frameBounds.width / 2);
          const translateY =
            heroBounds.top +
            heroBounds.height / 2 -
            (frameBounds.top + frameBounds.height / 2);
          const scale = heroBounds.width / frameBounds.width;

          animate(
            frame,
            [
              {
                transform: "translate3d(0, 0, 0) scale(1)",
                borderRadius: "28px",
              },
              {
                transform: `translate3d(${translateX}px, ${translateY}px, 0) scale(${scale})`,
                borderRadius: `${heroRadius / scale}px`,
              },
            ],
            { duration: 1500, easing: EASE_OUT },
          );

          const sourceBounds = wordmark.getBoundingClientRect();
          const targetBounds = heroTitleRef.current?.getBoundingClientRect();
          if (targetBounds && sourceBounds.width && sourceBounds.height) {
            const brandScale = Math.min(
              targetBounds.width / sourceBounds.width,
              targetBounds.height / sourceBounds.height,
              1,
            );
            const wordmarkX =
              targetBounds.left +
              targetBounds.width / 2 -
              (sourceBounds.left + sourceBounds.width / 2);
            const wordmarkY =
              targetBounds.top +
              targetBounds.height / 2 -
              (sourceBounds.top + sourceBounds.height / 2);
            wordmark.style.transformOrigin = "50% 50%";
            animate(
              wordmark,
              [
                { transform: "translate3d(0, 0, 0) scale(1)", opacity: 1 },
                {
                  transform: `translate3d(${wordmarkX}px, ${wordmarkY}px, 0) scale(${brandScale})`,
                  opacity: 0,
                },
              ],
              { duration: 1450, easing: EASE_OUT },
            );
          } else {
            animate(lockup, [{ opacity: 1 }, { opacity: 0 }], {
              duration: 450,
            });
          }

          animate(
            mark,
            [
              { opacity: 1, transform: "translate3d(0, 0, 0)" },
              { opacity: 0, transform: "translate3d(0, -10px, 0)" },
            ],
            { duration: 600, easing: EASE_OUT },
          );
        }, 4500);

        schedule(finishIntro, INTRO_COMPLETE_AT);
      }
}
