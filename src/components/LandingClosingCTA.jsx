import { ArrowRight, House } from "lucide-react";

export default function LandingClosingCTA() {
  return (
    <section
      className="mx-auto my-14 grid w-[calc(100%_-_2rem)] max-w-[1320px] scroll-mt-24 grid-cols-1 items-center gap-8 px-6 py-12 text-[#18283d] sm:px-10 sm:py-16 md:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)] lg:gap-14 lg:px-16 lg:py-20"
      aria-labelledby="vt-close-title"
    >
      <div className="flex min-w-0 max-w-2xl flex-col items-start gap-5">
        <span className="text-[10px] font-bold uppercase tracking-[0.18em] text-[#a85e43]">
          06 / MAKE IT YOURS
        </span>
        <h2
          id="vt-close-title"
          className="text-[clamp(2.25rem,4vw,3.75rem)] font-semibold leading-[1.06] tracking-[-0.055em] text-[#192c46]"
        >
          Ready for a smarter home?
        </h2>
        <p className="max-w-2xl text-sm leading-6 text-[#52657d] sm:text-base sm:leading-7">
          VikaTech brings modern control to everyday spaces while preserving
          the reliability of familiar switches. Whether you are exploring a
          home installation, a retrofit, or a larger project, start with a
          conversation about what your space needs.
        </p>
        <div className="mt-1 flex w-full flex-col gap-3 sm:flex-row sm:flex-wrap">
          <a
            className="group inline-flex min-h-12 w-full items-center justify-center gap-3 rounded-xl bg-[#23477f] px-5 text-sm font-semibold !text-white shadow-sm shadow-blue-950/10 transition duration-300 hover:-translate-y-0.5 hover:bg-[#3767ad] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e9c] motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:w-auto"
            href="/contact-sales"
          >
            Talk to the VikaTech team
            <ArrowRight
              className="transition-transform duration-300 group-hover:translate-x-1 motion-reduce:transition-none"
              size={18}
              aria-hidden="true"
            />
          </a>
          <a
            className="inline-flex min-h-12 w-full items-center justify-center rounded-xl border border-[#23477f]/35 bg-transparent px-5 text-sm font-semibold text-[#23477f] transition-colors duration-200 hover:border-[#23477f] hover:bg-[#23477f]/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#315e9c] motion-reduce:transition-none sm:w-auto"
            href="/login"
          >
            Explore the dashboard
          </a>
        </div>
      </div>

      <figure
        className="group relative flex min-h-[250px] min-w-0 items-center justify-center transition-transform duration-500 hover:-translate-y-1 motion-reduce:transition-none motion-reduce:hover:translate-y-0 sm:min-h-[320px] md:min-h-[360px]"
        aria-labelledby="vt-close-visual-caption"
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute right-[12%] top-[8%] size-52 rounded-full bg-[#dce8f5]/60 blur-3xl"
        />
        <House
          className="absolute right-[12%] top-[8%] h-36 w-36 text-[#d9e3ed] transition-transform duration-500 group-hover:-translate-y-1 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0 sm:h-48 sm:w-48"
          strokeWidth={0.75}
          aria-hidden="true"
        />
        <img
          src="/models/pcb_custom_front.png"
          alt="VikaTech custom PCB designed to connect familiar switches with app-based home control"
          className="relative z-10 h-44 w-full max-w-[440px] object-contain drop-shadow-[16px_22px_18px_rgba(5,20,45,0.18)] transition-transform duration-500 group-hover:scale-[1.025] motion-reduce:transition-none motion-reduce:group-hover:scale-100 sm:h-60"
          loading="lazy"
        />
        <figcaption
          id="vt-close-visual-caption"
          className="absolute inset-x-0 bottom-2 text-center text-[9px] font-semibold uppercase tracking-[0.13em] text-[#758296] sm:text-[10px]"
        >
          Custom VikaTech hardware / control made familiar
        </figcaption>
      </figure>
    </section>
  );
}
