"use client";

export default function LandingFooter({ introVisible }) {
  return (
      <footer
        inert={introVisible}
        className="mx-auto flex max-w-[1320px] flex-col items-start gap-5 px-6 py-10 text-[#68778a] sm:px-10 md:flex-row md:items-end md:justify-between lg:px-16"
      >
        <div className="flex flex-col gap-2">
          <img
            className="w-[140px] mix-blend-multiply"
            src="/vikatech_logo.png"
            alt="VikaTech"
          />
          <p className="text-xs">Connected control, designed for real life.</p>
        </div>
        <nav
          className="flex flex-wrap gap-x-5 gap-y-3 text-xs font-semibold text-[#3b5275]"
          aria-label="Footer navigation"
        >
          <a href="/contact-sales">Contact</a>
          <a href="/faq">FAQ</a>
          <a href="/partner-program">Partners</a>
          <a href="/privacy-policy">Privacy</a>
          <a href="/terms-of-service">Terms</a>
        </nav>
        <span className="text-xs">
          &copy; {new Date().getFullYear()} VikaTech
        </span>
      </footer>
  );
}
