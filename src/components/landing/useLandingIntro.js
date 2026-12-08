"use client";

import { useEffect, useLayoutEffect } from "react";
import { EASE_OUT, INTRO_SESSION_KEY } from "./constants";
import { runLandingIntroTimeline } from "./landingIntroSequence";

const useIsomorphicLayoutEffect =
  typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function useLandingIntro({
  introRootRef,
  introFrameRef,
  introLightSceneRef,
  introLockupRef,
  introMarkRef,
  introWordmarkRef,
  wordmarkMarkerRef,
  headerRef,
  heroRef,
  heroKickerRef,
  heroTitleRef,
  heroDescriptionRef,
  heroActionsRef,
  heroLightControlRef,
  heroBottomRef,
  setHeroLightPhase,
  setIntroVisible,
}) {
  useIsomorphicLayoutEffect(() => {
    const overlay = introRootRef.current;
    if (!overlay) return undefined;

    const isDevelopment = process.env.NODE_ENV !== "production";
    if (!isDevelopment) {
      try {
        if (window.sessionStorage.getItem(INTRO_SESSION_KEY) === "1") {
          setHeroLightPhase("on");
          setIntroVisible(false);
          return undefined;
        }
      } catch {
        // Play the intro if browser storage is unavailable.
      }
    }

    let active = true;
    let completed = false;
    let scrollLocked = false;
    let markerAnimationFrame = 0;
    const animations = [];
    const timers = [];
    const html = document.documentElement;
    const body = document.body;
    const hero = heroRef.current;
    const heroPhoto = hero?.querySelector(".vt-hero-photo");
    const introPhoto =
      introLightSceneRef.current?.querySelector(".vt-hero-photo");
    const introPhotoLayers = Array.from(
      introPhoto?.querySelectorAll(".vt-hero-photo-image") ?? [],
    );
    const introOnLayers = introPhotoLayers.filter(
      (element) =>
        element.classList.contains("vt-hero-photo-on") ||
        element.classList.contains("vt-hero-photo-mobile-on"),
    );
    const introOffLayers = introPhotoLayers.filter(
      (element) =>
        element.classList.contains("vt-hero-photo-off") ||
        element.classList.contains("vt-hero-photo-mobile-off"),
    );
    const header = headerRef.current;
    const headerNavItems = Array.from(
      header?.querySelectorAll(".vt-nav a, .vt-signin") ?? [],
    );
    const headerLogo = header?.querySelector(".vt-brand img");
    const previousHeroPhotoOpacity = heroPhoto?.style.opacity ?? "";
    const previousHeaderStyles = header
      ? {
          zIndex: header.style.zIndex,
          opacity: header.style.opacity,
          backgroundColor: header.style.backgroundColor,
        }
      : null;
    const previousHeaderItemColors = headerNavItems.map(
      (element) => element.style.color,
    );
    const previousHeaderLogoOpacity = headerLogo?.style.opacity ?? "";
    const previousHtmlOverflow = html.style.overflow;
    const previousBodyOverflow = body.style.overflow;
    const activeTheme = "light";
    const markAccent = activeTheme === "dark" ? "#27d978" : "#078548";
    const reducedMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    overlay.dataset.introTheme = activeTheme;
    overlay.style.backgroundColor =
      activeTheme === "dark" ? "#09090b" : "var(--vt-paper)";
    overlay.style.color = activeTheme === "dark" ? "#eaf5ec" : "#104c37";
    if (header) {
      header.style.zIndex = "110";
      header.style.opacity = "0";
      if (activeTheme === "dark") {
        header.style.backgroundColor = "#09090b";
        if (headerLogo) headerLogo.style.opacity = "0";
        headerNavItems.forEach((element) => {
          element.style.color = "#eaf5ec";
        });
      }
    }
    if (heroPhoto) heroPhoto.style.opacity = "0";
    introOnLayers.forEach((element) => {
      element.style.transition = "none";
      element.style.opacity = "0";
    });
    introOffLayers.forEach((element) => {
      element.style.transition = "none";
      element.style.opacity = "1";
      element.style.maskImage = "none";
      element.style.webkitMaskImage = "none";
    });
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    scrollLocked = true;

    const unlockPage = () => {
      if (!scrollLocked) return;
      html.style.overflow = previousHtmlOverflow;
      body.style.overflow = previousBodyOverflow;
      scrollLocked = false;
    };

    const clearTimers = () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers.length = 0;
    };

    const restoreIntroStyles = () => {
      if (heroPhoto) heroPhoto.style.opacity = previousHeroPhotoOpacity;
      introPhotoLayers.forEach((element) => {
        element.style.transition = "";
        element.style.opacity = "";
        element.style.maskImage = "";
        element.style.webkitMaskImage = "";
      });
      if (header && previousHeaderStyles) {
        header.style.zIndex = previousHeaderStyles.zIndex;
        header.style.opacity = previousHeaderStyles.opacity;
        header.style.backgroundColor = previousHeaderStyles.backgroundColor;
      }
      headerNavItems.forEach((element, index) => {
        element.style.color = previousHeaderItemColors[index];
      });
      if (headerLogo) headerLogo.style.opacity = previousHeaderLogoOpacity;
    };

    const cancelAnimations = () => {
      animations.forEach((animation) => {
        try {
          animation.cancel();
        } catch {
          // Ignore animations already cancelled by the browser.
        }
      });
      animations.length = 0;
    };

    const finishIntro = () => {
      if (completed) return;
      completed = true;
      clearTimers();
      if (markerAnimationFrame)
        window.cancelAnimationFrame(markerAnimationFrame);
      cancelAnimations();
      unlockPage();
      restoreIntroStyles();
      setHeroLightPhase("on");
      if (!isDevelopment) {
        try {
          window.sessionStorage.setItem(INTRO_SESSION_KEY, "1");
        } catch {
          // Storage is only an optimization for production sessions.
        }
      }
      setIntroVisible(false);
    };

    const schedule = (callback, delay) => {
      const timer = window.setTimeout(() => {
        const index = timers.indexOf(timer);
        if (index !== -1) timers.splice(index, 1);
        if (active && !completed) callback();
      }, delay);
      timers.push(timer);
      return timer;
    };

    const animate = (element, keyframes, options = {}) => {
      if (!element) return null;
      if (typeof element.animate !== "function") {
        throw new Error("Web Animations API is unavailable");
      }
      const animation = element.animate(keyframes, {
        fill: "both",
        easing: EASE_OUT,
        ...options,
      });
      animations.push(animation);
      return animation;
    };

    const revealHeader = (delay, duration, distance) => {
      if (!header) return;
      const items = Array.from(
        header.querySelectorAll(
          ".vt-brand, .vt-nav a, .vt-header-actions > a, .vt-menu-button",
        ),
      ).filter((element) => getComputedStyle(element).display !== "none");

      items.forEach((element, index) => {
        animate(
          element,
          [
            {
              opacity: 0,
              transform: distance ? `translate3d(0, ${distance}px, 0)` : "none",
            },
            { opacity: 1, transform: "none" },
          ],
          {
            delay: delay + index * (reducedMotion ? 35 : 70),
            duration,
          },
        );
      });
    };

    const revealHero = (delay, duration, distance) => {
      const items = [
        heroKickerRef.current,
        heroTitleRef.current,
        heroDescriptionRef.current,
        heroActionsRef.current,
        heroLightControlRef.current,
        heroBottomRef.current,
      ].filter(Boolean);

      items.forEach((element, index) => {
        animate(
          element,
          [
            {
              opacity: 0,
              transform: distance ? `translate3d(0, ${distance}px, 0)` : "none",
            },
            { opacity: 1, transform: "none" },
          ],
          {
            delay: delay + index * (reducedMotion ? 70 : 115),
            duration,
          },
        );
      });
    };


    try {
      runLandingIntroTimeline({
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
        isRunning: () => active && !completed,
        rememberMarkerAnimationFrame: (frame) => {
          markerAnimationFrame = frame;
        },
      });
    } catch (error) {
      if (process.env.NODE_ENV !== "production") {
        console.error(
          "[VikaTech intro] animation failed; showing the page",
          error,
        );
      }
      finishIntro();
    }
    return () => {
      active = false;
      clearTimers();
      if (markerAnimationFrame)
        window.cancelAnimationFrame(markerAnimationFrame);
      cancelAnimations();
      unlockPage();
      restoreIntroStyles();
    };
  }, [
    introRootRef,
    introFrameRef,
    introLightSceneRef,
    introLockupRef,
    introMarkRef,
    introWordmarkRef,
    wordmarkMarkerRef,
    headerRef,
    heroRef,
    heroKickerRef,
    heroTitleRef,
    heroDescriptionRef,
    heroActionsRef,
    heroLightControlRef,
    heroBottomRef,
    setHeroLightPhase,
    setIntroVisible,
  ]);
}
