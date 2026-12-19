"use client";

import { useRef, useState } from "react";
import "./landing-experience.css";
import LandingExperienceSections, { LandingReliabilitySection } from "./LandingExperienceSections";
import LandingFooter from "./LandingPageFooter";
import LandingHardwareSection from "./LandingHardwareSection";
import LandingHeader from "./LandingHeader";
import LandingHero from "./LandingPageHero";
import LandingIntroOverlay from "./LandingIntroOverlay";
import LandingPlatformSections from "./LandingPlatformSections";
import useLandingIntro from "./landing/useLandingIntro";

export default function LandingPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [introVisible, setIntroVisible] = useState(true);
  const [heroLightPhase, setHeroLightPhase] = useState("off");
  const landingRef = useRef(null);
  const introRootRef = useRef(null);
  const introLockupRef = useRef(null);
  const introMarkRef = useRef(null);
  const introWordmarkRef = useRef(null);
  const wordmarkMarkerRef = useRef(null);
  const introFrameRef = useRef(null);
  const introLightSceneRef = useRef(null);
  const headerRef = useRef(null);
  const heroRef = useRef(null);
  const heroKickerRef = useRef(null);
  const heroTitleRef = useRef(null);
  const heroDescriptionRef = useRef(null);
  const heroActionsRef = useRef(null);
  const heroLightControlRef = useRef(null);
  const heroBottomRef = useRef(null);
  const heroLightsOn = heroLightPhase === "on";
  const toggleHeroLights = () => {
    setHeroLightPhase((phase) => (phase === "on" ? "off" : "on"));
  };

  useLandingIntro({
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
  });

  return (
    <div ref={landingRef} className="vt-landing">
      <link
        rel="preload"
        as="image"
        href="/hero-vikatech-home.png"
        fetchPriority="high"
      />
      <link
        rel="preload"
        as="image"
        href="/hero-vikatech-home-mobile.png"
        media="(max-width: 680px)"
        fetchPriority="high"
      />
      <LandingIntroOverlay
        introVisible={introVisible}
        introRootRef={introRootRef}
        introFrameRef={introFrameRef}
        introLightSceneRef={introLightSceneRef}
        introLockupRef={introLockupRef}
        introMarkRef={introMarkRef}
        introWordmarkRef={introWordmarkRef}
        wordmarkMarkerRef={wordmarkMarkerRef}
      />
      <LandingHeader
        headerRef={headerRef}
        introVisible={introVisible}
        menuOpen={menuOpen}
        setMenuOpen={setMenuOpen}
      />
      <main id="top" inert={introVisible}>
        <LandingHero
          heroRef={heroRef}
          heroLightsOn={heroLightsOn}
          toggleHeroLights={toggleHeroLights}
          heroKickerRef={heroKickerRef}
          heroTitleRef={heroTitleRef}
          heroDescriptionRef={heroDescriptionRef}
          heroActionsRef={heroActionsRef}
          heroLightControlRef={heroLightControlRef}
          heroBottomRef={heroBottomRef}
        />
        <LandingExperienceSections />
        <LandingHardwareSection />
        <LandingReliabilitySection />
        <LandingPlatformSections />
      </main>
      <LandingFooter introVisible={introVisible} />
    </div>
  );
}
