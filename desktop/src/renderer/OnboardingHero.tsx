import React from 'react';

/** First launch, before any Kyara account is connected. */
export const OnboardingHero: React.FC<{ onConnectFirstAccount: () => void }> = ({ onConnectFirstAccount }) => (
  <div className="welcome">
    <div>
      <div>
        <h1>Ton compte Kyara avance sans toi</h1>
        <p>KyaraPal ouvre tes boosters gratuits, vend tes doublons et suit ta collection.</p>
      </div>
      <ol>
        <li>Connecte ton compte Kyara.</li>
        <li>Ton album se synchronise tout seul.</li>
        <li>Choisis ce que le pilote a le droit de faire.</li>
      </ol>
      <button type="button" className="btn btn--primary" onClick={onConnectFirstAccount}>Connecter mon compte</button>
      <p className="sub">Ta connexion reste sur cet ordinateur. Rien n'est vendu ni acheté tant que tu n'as pas lancé le pilote.</p>
    </div>
  </div>
);
