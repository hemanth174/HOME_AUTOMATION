"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  MapPin,
} from "lucide-react";
import LocationPicker from "@/components/LocationPicker";
import { CATEGORIES, CATEGORY_FIELDS } from "@/lib/orderCategories";
import { supabase } from "@/lib/supabase";

const fieldClass =
  "min-h-12 w-full min-w-0 rounded-xl border border-[#d5dde5] bg-white px-3.5 py-2.5 text-base text-[#18283d] placeholder:text-[#687889] focus:border-[#3b62a4] focus-visible:outline-2 focus-visible:outline-offset-2";
const actionClass =
  "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#18283d] px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-[#3b62a4] disabled:cursor-wait disabled:opacity-60 sm:w-auto";
const initialLocation = { lat: null, lng: null, address: "" };
const steps = ["Project details", "Contact & location"];
const contactFields = [
  {
    name: "full_name",
    label: "Full name",
    type: "text",
    autoComplete: "name",
    placeholder: "Your name",
  },
  {
    name: "email",
    label: "Email address",
    type: "email",
    autoComplete: "email",
    placeholder: "you@example.com",
  },
  {
    name: "phone",
    label: "Phone or WhatsApp",
    type: "tel",
    autoComplete: "tel",
    placeholder: "+91 98765 43210",
  },
];

export default function ContactSalesForm({ initialCategory }) {
  const router = useRouter();
  const headingRef = useRef(null);
  const submitting = useRef(false);
  const [step, setStep] = useState(0);
  const [category, setCategory] = useState(initialCategory);
  const [form, setForm] = useState({ full_name: "", email: "", phone: "" });
  const [projectDetails, setProjectDetails] = useState({});
  const [location, setLocation] = useState(initialLocation);
  const [showMap, setShowMap] = useState(false);
  const [signedIn, setSignedIn] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [saveDraft, setSaveDraft] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const draftKey = `vikatech.sales-draft.v1.${initialCategory}`;
  const details = projectDetails[category] ?? {};
  const selectedCategory = CATEGORIES.find(({ id }) => id === category);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      try {
        const saved = JSON.parse(sessionStorage.getItem(draftKey));
        if (!saved || !CATEGORIES.some(({ id }) => id === saved.category)) return;
        const text = (value) => typeof value === "string" ? value : "";
        setCategory(saved.category);
        setForm(Object.fromEntries(contactFields.map(({ name }) => [name, text(saved.form?.[name])])));
        setProjectDetails(Object.fromEntries(CATEGORIES.map(({ id }) => [id,
          Object.fromEntries(CATEGORY_FIELDS[id].map(({ key }) => [key, text(saved.projectDetails?.[id]?.[key])])),
        ])));
        setLocation({
          address: text(saved.location?.address),
          lat: Number.isFinite(saved.location?.lat) ? saved.location.lat : null,
          lng: Number.isFinite(saved.location?.lng) ? saved.location.lng : null,
        });
        setStep(saved.step === 1 ? 1 : 0);
        setSaveDraft(true);
      } catch {
        setStorageError(true);
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [draftKey]);

  useEffect(() => {
    if (!saveDraft) return;
    try {
      sessionStorage.setItem(draftKey, JSON.stringify({ step, category, form, projectDetails, location }));
    } catch {
      const frame = requestAnimationFrame(() => setStorageError(true));
      return () => cancelAnimationFrame(frame);
    }
  }, [saveDraft, draftKey, step, category, form, projectDetails, location]);

  function removeDraft() {
    try {
      sessionStorage.removeItem(draftKey);
      setSaveDraft(false);
    } catch {
      setStorageError(true);
    }
  }

  useEffect(() => {
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSignedIn(Boolean(session));
    });
    return () => subscription.unsubscribe();
  }, []);

  function moveTo(nextStep) {
    setError("");
    setStep(nextStep);
    requestAnimationFrame(() => headingRef.current?.focus());
  }

  function updateProjectDetail(key, value) {
    setProjectDetails((current) => ({
      ...current,
      [category]: { ...current[category], [key]: value },
    }));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (step === 0) {
      moveTo(1);
      return;
    }
    if (submitting.current) return;

    submitting.current = true;
    setError("");
    setSending(true);
    let submitted = false;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setSignedIn(false);
        setError("Sign in to submit. Your answers will stay in this tab.");
        return;
      }

      const response = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + session.access_token,
        },
        body: JSON.stringify({
          full_name: form.full_name.trim(),
          email: form.email.trim(),
          phone: form.phone.trim(),
          category,
          details,
          address: location.address.trim(),
          lat: location.lat,
          lng: location.lng,
        }),
      });
      if (response.status === 401) {
        setSignedIn(false);
        setError("Your session expired. Sign in again to submit.");
        return;
      }
      if (!response.ok) throw new Error("Order request failed");
      const { order } = await response.json();
      if (!order?.order_id) throw new Error("Order tracking ID missing");
      removeDraft();
      router.push("/track/" + encodeURIComponent(order.order_id));
      submitted = true;
    } catch {
      setError(
        "We couldn’t submit your inquiry. Please try again or email sales.",
      );
    } finally {
      if (!submitted) {
        submitting.current = false;
        setSending(false);
      }
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      aria-busy={sending}
      className="@container min-w-0 rounded-[1.5rem] border border-[#e3e1dc] bg-white shadow-[0_5px_24px_#18283d08]"
    >
      <ol
        aria-label="Inquiry progress"
        className="grid grid-cols-2 gap-3 rounded-t-[1.5rem] border-b border-[#e3e1dc] bg-[#f8fafc] px-4 py-4 sm:gap-5 sm:px-7"
      >
        {steps.map((label, index) => (
          <li
            key={label}
            aria-current={step === index ? "step" : undefined}
            className="flex min-w-0 items-center gap-2 text-[0.75rem] font-bold leading-snug text-[#526070] aria-[current=step]:text-[#315e9c] sm:text-sm"
          >
            <span
              aria-hidden="true"
              className={
                "grid size-7 shrink-0 place-items-center rounded-full " +
                (step === index
                  ? "bg-[#315e9c] text-[#fff]"
                  : step > index
                    ? "bg-[#e2f3e9] text-[#19613f]"
                    : "bg-[#e7edf4] text-[#526070]")
              }
            >
              {step > index ? <Check size={15} /> : index + 1}
            </span>
            {label}
          </li>
        ))}
      </ol>

      <div className="border-b border-[#e3e1dc] px-4 py-3 sm:px-7">
        <label className="relative flex min-h-11 cursor-pointer items-center gap-3 text-sm font-bold">
          <input type="checkbox" role="switch" checked={saveDraft} disabled={sending} aria-describedby="sales-draft-help" className="peer absolute inset-y-0 left-0 w-11 cursor-pointer opacity-0" onChange={(event) => {
            setStorageError(false);
            if (event.target.checked) setSaveDraft(true);
            else removeDraft();
          }} />
          <span aria-hidden="true" className="pointer-events-none relative h-6 w-11 shrink-0 rounded-full bg-slate-500 after:absolute after:top-1 after:left-1 after:size-4 after:rounded-full after:bg-white peer-checked:bg-[#315e9c] peer-checked:after:translate-x-5 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-3 peer-disabled:opacity-60" />
          Save draft in this tab
        </label>
        <p id="sales-draft-help" className="text-xs leading-relaxed text-[#526070]">Keeps your form details in this browser tab through reloads. Closing the tab or turning this off clears the saved draft.</p>
        {storageError && <p role="status" className="mt-2 text-xs text-red-800">This browser couldn’t update tab storage.</p>}
      </div>

      <div className="space-y-6 p-[clamp(1rem,4vw,2rem)]">
        <div>
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="scroll-mt-6 text-[clamp(1.3rem,3vw,1.85rem)] leading-tight font-extrabold tracking-tight"
          >
            {steps[step]}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#526070]">
            {step === 0
              ? "Choose the option that best matches your project."
              : "Tell us how to reach you. You can also add the installation address."}
          </p>
        </div>

        {step === 0 ? (
          <>
            <fieldset className="min-w-0">
              <legend className="mb-2 text-sm font-bold">
                Project type
              </legend>
              <div className="grid gap-2.5 @min-[31rem]:grid-cols-2">
                {CATEGORIES.map((option) => (
                  <label
                    key={option.id}
                    className="relative flex min-h-18 min-w-0 cursor-pointer items-start gap-3 rounded-xl border border-[#d5dde5] p-3 transition-colors hover:border-[#3b62a4] has-checked:border-[#3b62a4] has-checked:bg-[#edf2f8] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#3b62a4]"
                  >
                    <input
                      type="radio"
                      name="category"
                      value={option.id}
                      checked={category === option.id}
                      onChange={() => setCategory(option.id)}
                      className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[#3b62a4]"
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold">
                        {option.label}
                      </span>
                      <span className="mt-1 block text-xs leading-relaxed text-[#526070]">
                        {option.desc}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset key={category} className="min-w-0">
              <legend className="mb-3 text-sm font-bold">
                About the installation
              </legend>
              <div className="grid gap-4 @min-[31rem]:grid-cols-2">
                {CATEGORY_FIELDS[category].map((field) => (
                  <label
                    key={field.key}
                    className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold"
                  >
                    {field.label}
                    {field.type === "select" ? (
                      <select
                        value={details[field.key] ?? ""}
                        onChange={(event) =>
                          updateProjectDetail(field.key, event.target.value)
                        }
                        required
                        className={fieldClass}
                      >
                        <option value="" disabled>
                          Choose an option
                        </option>
                        {field.options.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type={field.type}
                        value={details[field.key] ?? ""}
                        onChange={(event) =>
                          updateProjectDetail(field.key, event.target.value)
                        }
                        required
                        min={field.type === "number" ? 0 : undefined}
                        placeholder={field.placeholder}
                        className={fieldClass}
                      />
                    )}
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        ) : (
          <>
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-[#526070]">
              Project{" "}
              <strong className="text-[#18283d]">
                {selectedCategory.label}
              </strong>
              <button
                type="button"
                onClick={() => moveTo(0)}
                disabled={sending}
                className="min-h-11 px-2 font-bold text-[#315e9c] underline underline-offset-3"
              >
                Edit
              </button>
            </p>
            <fieldset
              disabled={sending}
              className="grid min-w-0 gap-4 @min-[31rem]:grid-cols-2"
            >
              <legend className="sr-only">Contact details</legend>
              {contactFields.map(
                ({ name, label, type, autoComplete, placeholder }) => (
                  <label
                    key={name}
                    className="flex min-w-0 flex-col gap-1.5 text-sm font-semibold"
                  >
                    {label}
                    <input
                      name={name}
                      type={type}
                      autoComplete={autoComplete}
                      placeholder={placeholder}
                      value={form[name]}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          [name]: event.target.value,
                        }))
                      }
                      required
                      pattern={
                        type === "text" || type === "tel"
                          ? ".*\\S.*"
                          : undefined
                      }
                      className={fieldClass}
                    />
                  </label>
                ),
              )}
            </fieldset>

            <fieldset
              disabled={sending}
              className="min-w-0 rounded-2xl border border-[#d5dde5] bg-[#f8fafc] p-3.5 sm:p-5"
            >
              <legend className="sr-only">Installation address</legend>
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <label
                  htmlFor={!showMap ? "installation-address" : undefined}
                  className="text-sm font-bold"
                >
                  Installation address{" "}
                  <span className="font-normal text-[#526070]">
                    (optional)
                  </span>
                </label>
                <button
                  type="button"
                  aria-expanded={showMap}
                  aria-controls="installation-location"
                  onClick={() => setShowMap((open) => !open)}
                  className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-[#315e9c] hover:underline"
                >
                  <MapPin size={16} aria-hidden="true" />
                  {showMap ? "Use address field" : "Choose on map"}
                </button>
              </div>
              <div id="installation-location" className="mt-2 min-w-0">
                {showMap ? (
                  <LocationPicker value={location} onChange={setLocation} />
                ) : (
                  <input
                    id="installation-address"
                    name="address"
                    autoComplete="street-address"
                    value={location.address}
                    onChange={(event) =>
                      setLocation({
                        ...initialLocation,
                        address: event.target.value,
                      })
                    }
                    placeholder="Street, area or city"
                    className={fieldClass}
                  />
                )}
              </div>
            </fieldset>

            {signedIn === false && (
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl bg-[#edf2f8] px-4 py-3 text-sm text-[#18283d]">
                <p className="leading-relaxed">
                  Sign in to send your request. This form will stay open.
                </p>
                <a
                  href="/login"
                  target="_blank"
                  rel="noopener"
                  className="inline-flex min-h-11 items-center gap-1 font-bold text-[#315e9c] underline underline-offset-3"
                >
                  Sign in (new tab)
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              </div>
            )}
          </>
        )}

        {error && (
          <p
            role="alert"
            className="rounded-xl bg-red-50 px-4 py-3 text-sm font-semibold text-red-800"
          >
            {error}
          </p>
        )}
        <div className="flex flex-col-reverse gap-2 border-t border-[#e3e1dc] pt-4 sm:flex-row sm:items-center sm:justify-between">
          {step === 1 ? (
            <button
              type="button"
              onClick={() => moveTo(0)}
              disabled={sending}
              className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-4 text-sm font-bold text-[#315e9c] hover:bg-[#edf2f8] disabled:opacity-60 sm:justify-start"
            >
              <ArrowLeft size={17} aria-hidden="true" /> Back
            </button>
          ) : (
            <p className="text-center text-xs text-[#526070] sm:text-left">
              Next up: contact details and optional address
            </p>
          )}
          <button type="submit" disabled={sending} className={actionClass}>
            {step === 0
              ? "Continue"
              : sending
                ? "Submitting…"
                : "Submit inquiry"}
            <ArrowRight size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
    </form>
  );
}
