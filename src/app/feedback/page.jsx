import FeedbackForm from "@/components/FeedbackForm";

export const metadata = {
  title: "Share feedback | VikaTech",
  description: "Share a quick note to help improve your VikaTech experience.",
  robots: { index: false, follow: false },
};

export default function FeedbackPage() {
  return (
    <main className="mx-auto flex min-h-[100svh] w-full max-w-7xl flex-col justify-center px-4 py-10 sm:px-6">
      <FeedbackForm />
    </main>
  );
}
