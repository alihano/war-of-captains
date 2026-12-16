import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

export const metadata: Metadata = {
  title: "Terms — War of Captains",
  description: "Terms for playing War of Captains on Stellar.",
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms" updated="December 15, 2026">
      <p>
        These terms apply to the War of Captains game. By signing in and playing, you agree to them.
      </p>

      <h2>1. The game</h2>
      <p>
        War of Captains is a pirate idle tycoon that runs on the Stellar network. It currently runs on the <strong>Stellar Testnet</strong>:
        test Gold has no value and testnet data may be reset at any time.
      </p>

      <h2>2. Accounts</h2>
      <ul>
        <li>You sign in with a Stellar account you control: a passkey smart account or Varial.</li>
        <li>You are responsible for your device, your passkey and your account keys. War of Captains cannot recover them.</li>
        <li>One captain per Stellar account.</li>
      </ul>

      <h2>3. Gold</h2>
      <ul>
        <li>Gold brought into the game can be withdrawn to your Stellar account, less a flat fee. Large withdrawals are checked first.</li>
        <li>Gold and Diamonds earned in the game stay in the game and cannot be withdrawn.</li>
        <li>The weekly Diamond race carries no prizes.</li>
      </ul>

      <h2>4. Fair play</h2>
      <p>
        Bots, scripts, exploiting bugs and running multiple captains to manipulate the game are not allowed. We may ban captains and
        reverse what they gained this way.
      </p>

      <h2>5. Third-party services</h2>
      <p>
        The Stellar network, passkey wallet services and Varial are provided by third parties under their own terms.
      </p>

      <h2>6. Availability</h2>
      <p>The game is provided &ldquo;as is&rdquo; and may change, pause or end at any time.</p>

      <h2>7. Privacy</h2>
      <p>
        See the <a href="/privacy">Privacy Notice</a> for what we collect and how to delete it.
      </p>

      <h2>8. Changes</h2>
      <p>We may update these terms. The date above shows the latest version.</p>
    </LegalPage>
  );
}
