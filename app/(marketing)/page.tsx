import { Appbar, FAQ, Footer, Hero, HowItWorks } from '@/src/components';

export default function Home() {
  return (
    <main className="min-h-screen bg-white">
      <Appbar />
      <Hero />
      <HowItWorks />
      <FAQ />
      <Footer />
    </main>
  );
}
