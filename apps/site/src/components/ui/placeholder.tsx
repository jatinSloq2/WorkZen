export function Placeholder({ title }: { title: string }) {
  return (
    <main id="main" className="mx-auto max-w-5xl px-6 py-24">
      <h1 className="text-4xl font-bold">{title}</h1>
      <p className="mt-4">This page is planned and not built yet.</p>
    </main>
  );
}
