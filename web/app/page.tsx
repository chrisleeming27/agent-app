import { LogoMark } from "@/components/LogoMark";

export default function Home() {
  return (
    <main className="page stack">
      <LogoMark size={40} />
      <h1>Know My Home</h1>
      <p className="muted">
        Verified property fact sheets for New Zealand open homes. Vendors answer once, agents check and sign off, buyers
        scan a QR code.
      </p>
    </main>
  );
}
