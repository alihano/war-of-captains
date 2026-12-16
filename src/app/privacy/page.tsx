import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/legal-page";

// It describes what the code in this repository actually does; keep it in sync if that changes.

export const metadata: Metadata = {
  title: "Privacy Notice — War of Captains",
  description: "What War of Captains collects (your public Stellar address and your game data — never email), why, and how to delete it.",
};

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Notice" updated="December 15, 2026">
      <p>
        This notice explains, in plain language, what the War of Captains game collects and why. We do{" "}
        <strong>not</strong> collect email addresses, phone numbers, real names or payment details.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Your Stellar address</strong> — the public address of the account you sign in with (a passkey smart account or
          Varial). Signing in is a one-time authorization that is checked, not submitted: it moves nothing and costs nothing.
        </li>
        <li>
          <strong>Your captain</strong> — your captain&apos;s name (a generated pirate name until you change it), when you joined and
          were last seen, and your island, ships, clan and leaderboard scores.
        </li>
        <li>
          <strong>Gold movements</strong> — your deposits and withdrawals: amounts, the Stellar addresses involved and their
          transaction hashes. These transactions are also public on the Stellar network.
        </li>
        <li>
          <strong>Security data</strong> — a session cookie, short-lived one-time sign-in challenges, and a log of sign-in and
          moderation events that records account IDs and reasons. Your IP address is used briefly in server memory for rate limiting
          and is not stored in our database.
        </li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To run your island and keep your progress.</li>
        <li>To credit your deposits and send your withdrawals.</li>
        <li>To show leaderboards and clans.</li>
        <li>To prevent abuse, such as automated play or duplicate captains.</li>
      </ul>

      <h2>What is public</h2>
      <p>
        Leaderboards and clans show your captain&apos;s name and scores. Your Stellar address is not shown on this site, but your
        deposits and withdrawals are visible on the Stellar network, as every Stellar transaction is.
      </p>

      <h2>Cookies and browser storage</h2>
      <ul>
        <li>
          <strong>Session cookie</strong> — keeps you signed in (up to 6 hours before you create a captain, up to 30 days after).
        </li>
        <li>
          <strong>Account details</strong> — which account you signed in with (its address, and for a passkey the passkey&apos;s
          ID) is kept in your browser&apos;s local storage so you can sign in again. Your passkey itself stays on your device.
        </li>
      </ul>
      <p>We use no advertising or analytics cookies.</p>

      <h2>Who else is involved</h2>
      <p>We don&apos;t sell your data. These providers process data so the game can work:</p>
      <ul>
        <li>our hosting provider (a server that runs the site and database);</li>
        <li>
          <strong>the Stellar network</strong> and its public RPC and Horizon services, which your browser and our server talk to;
        </li>
        <li>
          <strong>the passkey wallet services</strong> (a relayer that submits and pays for smart-account transactions, and an
          indexer that finds the account for a passkey), only if you use a passkey;
        </li>
        <li>
          <strong>Varial</strong>, only if you choose to sign in with it.
        </li>
      </ul>

      <h2>How long we keep it</h2>
      <p>
        Sign-in challenges and unused sessions expire within hours and are deleted automatically. Your captain is kept until you ask
        us to delete it. Records of deposits and withdrawals are kept so Gold balances stay correct.
      </p>

      <h2>Your choices</h2>
      <ul>
        <li>Change your captain&apos;s name at any time.</li>
        <li>Request deletion of your captain from the game. Once processed, your captain and island are removed.</li>
        <li>Contact the team through the official War of Captains X account linked in the site footer.</li>
      </ul>

      <h2>Security</h2>
      <p>
        Sign-in challenges are one-time, expire quickly and are bound to this website. Sessions use secure, HTTP-only cookies. Data is
        stored in a private database that is not exposed to the internet. Never share a secret key or recovery phrase with anyone —
        we will never ask for them.
      </p>

      <h2>Changes</h2>
      <p>We may update this notice as the game develops. The date at the top shows the latest version.</p>
    </LegalPage>
  );
}
